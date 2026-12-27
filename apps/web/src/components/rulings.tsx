"use client";

import type { Ruling } from "@arcanum/db";
import { useEffect, useState } from "react";

/** Give it the card's ID as its key, so one card's rulings never show under another. */
export function Rulings({ oracleId }: { oracleId: string }) {
  const [rulings, setRulings] = useState<Ruling[] | "failed">();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/cards/${oracleId}/rulings`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setRulings((await response.json()).rulings);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRulings("failed");
      });
    return () => controller.abort();
  }, [oracleId]);

  if (!rulings) return null;
  if (rulings === "failed")
    return <p className="type">Could not load the rulings</p>;
  if (rulings.length === 0) return <p className="type">No rulings</p>;
  return (
    <details>
      <summary>Rulings ({rulings.length})</summary>
      <ul className="rulings">
        {rulings.map(({ source, publishedAt, comment }) => (
          <li key={`${publishedAt} ${comment}`}>
            {comment}
            <span className="type">
              {source === "wotc" ? "Wizards of the Coast" : "Scryfall note"},{" "}
              {publishedAt}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
