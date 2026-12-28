"use client";

import {
  type CollectionColumns,
  type RowProblem,
  writeCsv,
} from "@arcanum/core";
import type { CollectionPreview } from "@arcanum/db";
import { type ReactNode, useState } from "react";
import {
  type CollectionUpload,
  checkCollection,
  deleteCollection,
  saveCollection,
} from "../collection-actions.ts";
import { ColumnChoices } from "./column-choices.tsx";

const SHOWN = 50;
const number = (value: number) => value.toLocaleString("en");

/** Adding cards and deleting them all. Out of the way once there are cards to look at. */
export function CollectionImport({
  hasCollection,
  children,
}: {
  hasCollection: boolean;
  /** Past imports. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(!hasCollection);
  const [upload, setUpload] = useState<CollectionUpload>();
  const [preview, setPreview] = useState<CollectionPreview>();
  /** Column choices that the preview does not show yet. */
  const [columns, setColumns] = useState<CollectionColumns>();
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Changing the key empties the file field.
  const [attempt, setAttempt] = useState(0);

  const work = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch {
      setMessage("Something went wrong and nothing was saved. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const check = (next: CollectionUpload) =>
    work(async () => {
      // The same file read another way keeps its preview on screen meanwhile.
      if (next.text !== upload?.text) setPreview(undefined);
      setColumns(undefined);
      setUpload(next);
      const result = await checkCollection(next);
      if ("error" in result) {
        setPreview(undefined);
        setMessage(result.error);
      } else setPreview(result.preview);
    });
  const reset = () => {
    setUpload(undefined);
    setPreview(undefined);
    setColumns(undefined);
    setAttempt((n) => n + 1);
  };
  const save = (input: CollectionUpload, expectedCopies: number) =>
    work(async () => {
      const problem = await saveCollection({
        ...input,
        expectedCopies,
        replace: replace || !hasCollection,
      });
      if (problem) return setMessage(problem);
      reset();
      setOpen(false);
      setMessage(`Imported ${number(expectedCopies)} cards.`);
    });

  return (
    <section aria-label="Import">
      <p role="status">{busy ? "Working…" : message}</p>
      <details
        className="manage"
        open={open}
        onToggle={(event) => {
          // Those inside report here too.
          if (event.target === event.currentTarget)
            setOpen(event.currentTarget.open);
        }}
      >
        <summary>{hasCollection ? "Import or delete" : "Import cards"}</summary>
        <p className="note">
          Use a ManaBox export, another CSV with card names, or a plain list
          such as “2 Sol Ring”. You see what will happen before anything is
          saved.
        </p>
        <form onSubmit={(event) => event.preventDefault()}>
          <label>
            CSV or text file
            <input
              key={attempt}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              disabled={busy}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                if (file.size > 8_000_000)
                  return setMessage(
                    "This file is too large. The limit is 8 MB.",
                  );
                await check({
                  fileName: file.name.slice(0, 255),
                  text: await file.text(),
                  includeLists: false,
                });
              }}
            />
          </label>
        </form>
        {preview && upload && (
          <form onSubmit={(event) => event.preventDefault()}>
            {preview.needsColumns ? (
              <p role="alert">
                We do not know the columns in this file. Choose the card name,
                or the set and collector number.
              </p>
            ) : (
              <p>
                <span className="big">{number(preview.copies)} cards</span>{" "}
                ready to import, {number(preview.differentCards)} of them
                different.
              </p>
            )}
            {preview.columns && (
              <ColumnChoices
                key={upload.text}
                value={columns ?? preview.columns}
                firstRows={preview.firstRows}
                open={preview.needsColumns}
                onChange={setColumns}
              >
                <button
                  type="button"
                  disabled={busy || !columns}
                  onClick={() => check({ ...upload, columns })}
                >
                  Use these columns
                </button>
              </ColumnChoices>
            )}
            {preview.proxies > 0 && (
              <p>
                {number(preview.proxies)} are proxies. They are kept but not
                counted as owned.
              </p>
            )}
            {(preview.skippedRows > 0 || upload.includeLists) && (
              <label>
                <input
                  type="checkbox"
                  checked={upload.includeLists}
                  disabled={busy}
                  onChange={(event) =>
                    check({ ...upload, includeLists: event.target.checked })
                  }
                />
                Also import rows from lists and decks
                {preview.skippedRows > 0 &&
                  ` (${number(preview.skippedRows)} left out, because they may be wishes or repeat your binders)`}
              </label>
            )}
            <Rows
              title="will not be imported"
              rows={preview.problems}
              header={preview.header}
              open
            />
            <Rows
              title="will be imported, but check them"
              rows={preview.notes}
              header={preview.header}
            />
            {hasCollection && (
              <fieldset className="choices">
                <legend>
                  What about the cards already in your collection?
                </legend>
                <label>
                  <input
                    type="radio"
                    name="mode"
                    checked={replace}
                    onChange={() => setReplace(true)}
                  />
                  Replace them with this file
                </label>
                <label>
                  <input
                    type="radio"
                    name="mode"
                    checked={!replace}
                    onChange={() => setReplace(false)}
                  />
                  Keep them and add these
                </label>
              </fieldset>
            )}
            {!replace && preview.alreadyImported && (
              <p className="alerts" role="alert">
                You already imported this exact file. Adding it again would
                count every card twice.
              </p>
            )}
            <span className="actions">
              <button
                type="button"
                className="primary"
                disabled={busy || !!columns || preview.copies === 0}
                onClick={() => save(upload, preview.copies)}
              >
                Import {number(preview.copies)} cards
              </button>
              <button type="button" disabled={busy} onClick={reset}>
                Cancel
              </button>
            </span>
          </form>
        )}
        {hasCollection && (
          <DeleteCollection
            onDelete={() =>
              work(async () => {
                await deleteCollection();
                setMessage("Collection deleted.");
              })
            }
          />
        )}
        {children}
      </details>
    </section>
  );
}

function Rows({
  title,
  rows,
  header,
  open = false,
}: {
  title: string;
  rows: RowProblem[];
  header: string[];
  open?: boolean;
}) {
  if (rows.length === 0) return null;
  const download = () => {
    const width = Math.max(
      header.length,
      ...rows.map((row) => row.cells.length),
    );
    const pad = (cells: string[]) => [
      ...cells,
      ...Array<string>(width - cells.length).fill(""),
    ];
    const csv = writeCsv([
      [...pad(header), "Problem"],
      ...rows.map((row) => [...pad(row.cells), row.reason]),
    ]);
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv" }),
    );
    Object.assign(document.createElement("a"), {
      href: url,
      download: "rows-to-check.csv",
    }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <details open={open}>
      <summary>
        {number(rows.length)} {rows.length === 1 ? "row" : "rows"} {title}
      </summary>
      <ul>
        {rows.slice(0, SHOWN).map((row) => (
          <li key={row.line}>
            Line {row.line}: {row.reason}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && (
        <p className="note">
          Showing the first {SHOWN}. The download has all of them.
        </p>
      )}
      <button type="button" onClick={download}>
        Download these rows
      </button>
    </details>
  );
}

function DeleteCollection({ onDelete }: { onDelete: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="danger" onClick={() => setAsking(true)}>
        Delete collection
      </button>
    );
  return (
    <p>
      This deletes every card in your collection and its import history. Your
      decks stay.{" "}
      <button type="button" className="danger" onClick={onDelete}>
        Delete for good
      </button>{" "}
      <button type="button" onClick={() => setAsking(false)}>
        Keep it
      </button>
    </p>
  );
}
