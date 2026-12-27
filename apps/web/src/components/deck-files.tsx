import { useState } from "react";
import { removeDeck } from "../deck-actions.ts";
import type { DeckView } from "../deck-view.ts";
import type { ExportFormat } from "../export-deck.ts";

export function Export({ deck }: { deck: DeckView }) {
  const [copied, setCopied] = useState("");
  const link = (format: ExportFormat) =>
    `/api/decks/${deck.id}/export?format=${format}`;
  const copy = async () => {
    try {
      const response = await fetch(link("text"));
      if (!response.ok) throw new Error("Export failed");
      await navigator.clipboard.writeText(await response.text());
      setCopied("Copied. Paste it into another deck site.");
    } catch {
      setCopied("Could not copy. Download the text file instead.");
    }
  };
  return (
    <details>
      <summary>Export</summary>
      {deck.validation.status !== "legal" && (
        <p className="note">
          This deck is not a complete legal deck yet. You can still export it.
        </p>
      )}
      <p className="links">
        <button type="button" onClick={copy}>
          Copy as text
        </button>
        <a href={link("text")} download>
          Text file
        </a>
        <a href={link("csv")} download>
          Spreadsheet (CSV)
        </a>
        <a href={link("backup")} download>
          Full backup
        </a>
      </p>
      <p role="status">{copied}</p>
      <p className="note">
        Only the full backup keeps your theme, locks, exclusions and limits.
        Open it from “New deck” to restore it. History is not included.
      </p>
    </details>
  );
}

export function History({
  deck,
  onRestore,
}: {
  deck: DeckView;
  onRestore: (version: number) => void;
}) {
  return (
    <details>
      <summary>History</summary>
      <ul className="cards">
        {deck.history.map(({ number, summary }) => (
          <li key={number}>
            <span className="name">
              {number}. {summary}
            </span>
            <span className="actions">
              {number === deck.version ? (
                <em>Showing</em>
              ) : (
                <button
                  type="button"
                  aria-label={`Go to version ${number}`}
                  onClick={() => onRestore(number)}
                >
                  Go to this
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Manage({
  deck,
  onRename,
  onError,
}: {
  deck: DeckView;
  onRename: (name: string) => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(deck.name);
  const [deleting, setDeleting] = useState(false);
  return (
    <details>
      <summary>Rename or delete</summary>
      <form
        className="inline"
        onSubmit={(event) => {
          event.preventDefault();
          onRename(name);
        }}
      >
        <label>
          Deck name
          <input
            value={name}
            required
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit">Rename</button>
      </form>
      {deleting ? (
        <p ref={(warning) => warning?.focus()} tabIndex={-1}>
          This deletes the deck and its history for good.{" "}
          <button
            type="button"
            className="danger"
            onClick={async () =>
              onError(await removeDeck(deck.id, deck.revision))
            }
          >
            Delete for good
          </button>{" "}
          <button type="button" onClick={() => setDeleting(false)}>
            Keep it
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="danger"
          onClick={() => setDeleting(true)}
        >
          Delete deck
        </button>
      )}
    </details>
  );
}
