import { BRACKETS, type BuildCheck, type BuildLimits } from "@arcanum/core";
import { useState } from "react";
import { explain } from "../explain.ts";

/** Hard limits for building the deck, and whether everything asked for can fit together. */
export function BuildLimitsForm({
  limits: saved,
  saving,
  check: { status, conflicts },
  pricesFrom,
  onChange: save,
  onBuild,
}: {
  limits: BuildLimits;
  saving: boolean;
  check: BuildCheck;
  pricesFrom: string | null;
  onChange: (limits: BuildLimits) => void;
  onBuild: () => void;
}) {
  // What the player chose but the server has not confirmed. Without it, a quick second change would undo the first.
  const [chosen, setChosen] = useState<BuildLimits>();
  if (chosen && !saving) setChosen(undefined);
  const limits = chosen ?? saved;
  const onChange = (next: BuildLimits) => {
    setChosen(next);
    save(next);
  };
  return (
    <details className="limits">
      <summary>Build this deck</summary>
      <p className="note">
        Arcanum fills the empty slots with cards that suit your commander and
        theme, then adds lands. It is a first draft to improve, not a finished
        list. Nothing already in the deck is removed, and you can undo it. Open
        a card to see why it was added.
      </p>
      <div className="fields">
        <label>
          Budget for new cards (US$)
          <input
            // Another tab can change the budget, and this field must follow.
            key={limits.budgetUsd}
            type="number"
            inputMode="decimal"
            min={0}
            max={1_000_000}
            step="0.01"
            placeholder="No limit"
            defaultValue={limits.budgetUsd}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={({ target }) => {
              if (!target.reportValidity()) return;
              const budgetUsd =
                target.value === "" ? undefined : Number(target.value);
              if (budgetUsd !== limits.budgetUsd)
                onChange({ ...limits, budgetUsd });
            }}
          />
        </label>
        <p>
          <label htmlFor="highest-bracket">Highest bracket</label>
          <select
            id="highest-bracket"
            value={limits.bracket ?? ""}
            onChange={({ target }) =>
              onChange({
                ...limits,
                bracket: target.value ? Number(target.value) : undefined,
              })
            }
          >
            <option value="">Not set</option>
            {BRACKETS.map(({ number, name }) => (
              <option key={number} value={number}>
                {number}: {name}
              </option>
            ))}
          </select>
        </p>
      </div>
      <label>
        <input
          type="checkbox"
          checked={limits.ownedOnly ?? false}
          onChange={({ target }) =>
            onChange({ ...limits, ownedOnly: target.checked || undefined })
          }
        />
        Build only from my collection, plus basic lands
      </label>
      {(limits.bracket ?? 0) >= 4 && (
        <label>
          <input
            type="checkbox"
            checked={limits.noCombos ?? false}
            onChange={({ target }) =>
              onChange({ ...limits, noCombos: target.checked || undefined })
            }
          />
          Build without a combo
        </label>
      )}
      <div role="status">
        {status === "ready" && (
          <p>✓ Your commander, locked cards and limits fit together.</p>
        )}
        {status === "needs_commander" && (
          <p>Choose a commander before building.</p>
        )}
        {status === "impossible" && (
          <>
            <p className="short">No deck can meet all of this:</p>
            <ul>
              {conflicts.map((conflict) => (
                <li key={conflict.message}>{explain(conflict)}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      <button
        type="button"
        disabled={saving || status !== "ready"}
        onClick={onBuild}
      >
        Fill the empty slots
      </button>
      <p className="note">
        The budget covers cards you do not own, at the cheapest price Scryfall
        lists{pricesFrom && ` on ${pricesFrom}`}. Shipping is not included.
        Brackets are Wizards’ guidance, not a rule, and only Game Changers and
        two-card combos are checked so far. Without a bracket, new cards stay
        within Bracket 3. Brackets 4 and 5 build a faster deck around a combo
        that wins, with cheaper cards and more ways to find the best ones.
      </p>
    </details>
  );
}
