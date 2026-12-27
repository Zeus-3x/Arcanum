"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createDeckFromForm } from "../deck-actions.ts";

export function NewDeckForm() {
  const [state, submit, pending] = useActionState(createDeckFromForm, {
    name: "",
    list: "",
    errors: [],
  });
  if (state.made)
    return (
      <div role="status">
        <p>Your deck is ready. Check that we read these lines correctly:</p>
        <ul>
          {state.made.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <p>
          <Link className="button primary" href={`/decks/${state.made.id}`}>
            Open the deck
          </Link>
        </p>
      </div>
    );
  return (
    <form action={submit} className="new-deck">
      <label>
        Deck name (optional)
        <input
          name="name"
          maxLength={100}
          defaultValue={state.name}
          placeholder="Named after its commander"
        />
      </label>
      <label>
        Paste a decklist
        <textarea
          name="list"
          rows={14}
          defaultValue={state.list}
          placeholder={
            "Commander\n1 Krenko, Mob Boss\n\nDeck\n1 Sol Ring\n30 Mountain"
          }
        />
      </label>
      <label>
        Or open a list or backup file
        <input
          name="file"
          type="file"
          accept=".txt,.json,text/plain,application/json"
        />
      </label>
      {state.errors.length > 0 && (
        <div className="alerts" role="alert">
          <p>Nothing was saved. Fix these lines and try again:</p>
          <ul>
            {state.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      <button type="submit" className="primary" disabled={pending}>
        {pending ? "Creating…" : "Create deck"}
      </button>
    </form>
  );
}
