"use server";

import { COLLECTION_COLUMNS, CsvError } from "@arcanum/core";
import {
  type CollectionPreview,
  clearCollection,
  importCollection,
  PreviewChangedError,
  previewCollection,
} from "@arcanum/db";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "./db.ts";
import { BusyError, limited } from "./limits.ts";
import { currentUserId } from "./user.ts";

const MAX_LENGTH = 8_000_000;

const upload = z.strictObject({
  fileName: z.string().max(255),
  text: z
    .string()
    .max(MAX_LENGTH, "This file is too large. The limit is 8 MB")
    .refine(
      (text) => !text.includes("\0"),
      "This does not look like a text or CSV file",
    ),
  includeLists: z.boolean(),
  columns: z
    .strictObject({
      hasHeader: z.boolean(),
      at: z.partialRecord(z.enum(COLLECTION_COLUMNS), z.int().min(0).max(999)),
    })
    .optional(),
});
const commit = upload.extend({ replace: z.boolean(), expectedCopies: z.int() });

export type CollectionUpload = z.infer<typeof upload>;

const explain = (error: unknown): string => {
  if (error instanceof z.ZodError)
    return error.issues.map((issue) => issue.message).join(". ");
  if (
    error instanceof BusyError ||
    error instanceof CsvError ||
    error instanceof RangeError ||
    error instanceof PreviewChangedError
  )
    return error.message;
  throw error;
};

export async function checkCollection(
  input: CollectionUpload,
): Promise<{ preview: CollectionPreview } | { error: string }> {
  const ownerId = await currentUserId("/collection");
  try {
    return {
      preview: await limited(ownerId, ["heavy"], async () =>
        previewCollection(getDb(), ownerId, upload.parse(input)),
      ),
    };
  } catch (error) {
    return { error: explain(error) };
  }
}

/** Returns a message if nothing was saved. */
export async function saveCollection(
  input: z.infer<typeof commit>,
): Promise<string | undefined> {
  const ownerId = await currentUserId("/collection");
  try {
    await limited(ownerId, ["change", "heavy"], async () =>
      importCollection(getDb(), ownerId, commit.parse(input)),
    );
  } catch (error) {
    return explain(error);
  }
  refresh();
}

export async function deleteCollection(): Promise<void> {
  await clearCollection(getDb(), await currentUserId("/collection"));
  refresh();
}
