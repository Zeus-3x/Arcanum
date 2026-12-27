import { createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { z } from "zod";
import type { CatalogFile } from "./import.ts";

const MANIFEST = "https://api.scryfall.com/bulk-data";
export type BulkFile = "default-cards" | "rulings" | "oracle-tags";

// Scryfall requires both headers and asks for an accurate application name.
const scryfallHeaders = {
  "User-Agent": process.env.SCRYFALL_USER_AGENT || "mtg-deck-builder/0.1",
  Accept: "application/json;q=0.9,*/*;q=0.8",
};

const manifest = z.object({
  updated_at: z.iso.datetime({ offset: true }),
  compressed_size: z.number().int().positive(),
  jsonl_download_uri: z.url({
    protocol: /^https$/,
    hostname: /(^|\.)scryfall\.io$/,
  }),
});

async function get(
  url: string,
  timeout: number,
  headers = scryfallHeaders,
): Promise<Response> {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Got ${response.status} for ${url}`);
  return response;
}

/** Downloads the current file of one kind, or returns nothing if it is no newer than `since`. */
export async function downloadBulkFile(
  kind: BulkFile,
  directory: string,
  since?: Date,
): Promise<CatalogFile | undefined> {
  const latest = manifest.parse(
    await (await get(`${MANIFEST}/${kind}`, 30_000)).json(),
  );
  const updatedAt = new Date(latest.updated_at);
  if (since && updatedAt <= since) return undefined;

  const response = await get(latest.jsonl_download_uri, 10 * 60_000);
  if (!response.body) throw new Error("Scryfall sent an empty file");
  const path = join(directory, `${kind}.jsonl.gz`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path));
  const { size } = await stat(path);
  if (size !== latest.compressed_size) {
    throw new Error(
      `Downloaded ${size} bytes; expected ${latest.compressed_size}`,
    );
  }
  return { path, source: `scryfall:${kind.replace("-", "_")}`, updatedAt };
}

// Commander Spellbook asks for whole copies to be taken from this file, not from its API.
const COMBOS = "https://json.commanderspellbook.com/variants.json.gz";
/** New combos mostly come with new sets, so there is no need to load this big file every day. */
const COMBOS_EVERY = 6 * 24 * 60 * 60_000;

/** Downloads Commander Spellbook's combos, or returns nothing if ours are recent enough. */
export async function downloadCombos(
  directory: string,
  since?: Date,
): Promise<CatalogFile | undefined> {
  if (since && Date.now() - since.getTime() < COMBOS_EVERY) return undefined;
  const response = await get(COMBOS, 10 * 60_000, {
    "User-Agent": "mtg-deck-builder/0.1",
    Accept: "application/json",
  });
  const updatedAt = new Date(response.headers.get("last-modified") ?? "");
  if (Number.isNaN(updatedAt.getTime()) || !response.body)
    throw new Error("Commander Spellbook sent an unexpected answer");
  if (since && updatedAt <= since) {
    await response.body.cancel();
    return undefined;
  }
  const path = join(directory, "combos.json.gz");
  const body = Readable.fromWeb(response.body);
  const file = createWriteStream(path);
  // Their server declares the compression, so fetch has already undone it. Unpacked, the file takes 800 MB.
  if (response.headers.has("content-encoding"))
    await pipeline(body, createGzip({ level: 1 }), file);
  else await pipeline(body, file);
  return { path, source: "commander-spellbook:variants", updatedAt };
}
