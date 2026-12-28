"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { deleteAccount } from "../auth-actions.ts";

export function DeleteAccount() {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  /** The button that was pressed disappears, so the harmless one that takes its place gets the focus. */
  const ask = (value: boolean) => {
    flushSync(() => setAsking(value));
    button.current?.focus();
  };
  return asking ? (
    <form action={deleteAccount} className="confirm">
      <p>
        This deletes your decks, their history and your collection. It cannot be
        undone.
      </p>
      <button type="submit" className="danger">
        Delete everything
      </button>
      <button ref={button} type="button" onClick={() => ask(false)}>
        Keep my account
      </button>
    </form>
  ) : (
    <button
      ref={button}
      type="button"
      className="danger"
      onClick={() => ask(true)}
    >
      Delete account
    </button>
  );
}
