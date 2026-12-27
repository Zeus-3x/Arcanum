import { useEffect, useRef, useState } from "react";
import type { CardView } from "../card-view.ts";
import { COLOR_NAMES, goalName } from "../explain-reason.ts";
import type { SwapsView, SwapView } from "../find-swaps.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { rulesOf } from "./card-text.tsx";
import { Mana, RulesText } from "./mana.tsx";

/** Give it the card and deck revision as its key, so old suggestions never stay. */
export function Swaps({
  deckId,
  card,
  onSwap,
}: {
  deckId: string;
  card: CardView;
  onSwap: (next: CardView) => void;
}) {
  const peek = usePeek();
  const [found, setFound] = useState<SwapsView | "loading">();
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  const find = async () => {
    if (found === "loading") return;
    const controller = new AbortController();
    request.current = controller;
    setFound("loading");
    try {
      const response = await fetch(
        `/api/decks/${deckId}/swaps?card=${card.oracleId}`,
        { signal: controller.signal },
      );
      if (!response.ok) throw new Error(`Status ${response.status}`);
      setFound(await response.json());
    } catch {
      if (!controller.signal.aborted)
        setFound({ message: "Could not find replacements. Try again." });
    }
  };

  return (
    <section className="swaps" aria-label="Replacements">
      <button type="button" aria-disabled={found === "loading"} onClick={find}>
        {found === "loading" ? "Looking…" : "Find replacements"}
      </button>
      <div role="status">
        {found && found !== "loading" && "message" in found && (
          <p>{found.message}</p>
        )}
        {found && found !== "loading" && "swaps" in found && (
          <p className="note">
            {found.swaps.length === 0
              ? "No other card with a similar job fits your limits."
              : `${found.swaps.length} ${found.swaps.length === 1 ? "replacement" : "replacements"}`}
          </p>
        )}
      </div>
      {found && found !== "loading" && "swaps" in found && (
        <ul className="finds">
          {found.swaps.map((swap) => (
            <li key={swap.card.oracleId}>
              <span {...peek(swap.card)}>
                <CardImage card={swap.card} />
              </span>
              <div>
                <p className="title">
                  <b>{swap.card.name}</b>
                  <Mana cost={swap.card.faces[0]?.manaCost ?? ""} />
                </p>
                <p className="rules">
                  <RulesText text={rulesOf(swap.card)} />
                </p>
                <p className="type">{describeSwap(card, swap).join(" ")}</p>
                <button
                  type="button"
                  aria-label={`Swap ${card.name} for ${swap.card.name}`}
                  onClick={() => onSwap(swap.card)}
                >
                  Swap
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What changes if you swap, in plain words. */
export function describeSwap(old: CardView, swap: SwapView): string[] {
  const { card, owned, usd, goals, colors, solves, causes } = swap;
  const difference = card.manaValue - old.manaValue;
  const colorList = (list: (keyof typeof COLOR_NAMES)[]) =>
    list.map((color) => COLOR_NAMES[color]).join(", ") || "no colored";
  return [
    owned
      ? "You own it."
      : usd === null
        ? "Price unknown."
        : `About $${usd.toFixed(2)}.`,
    ...(difference === 0
      ? []
      : [
          `Costs ${Math.abs(difference)} mana ${difference > 0 ? "more" : "less"}.`,
        ]),
    ...(colors && colorList(colors.from) !== colorList(colors.to)
      ? [
          `Makes or finds ${colorList(colors.to)} mana instead of ${colorList(colors.from)}.`,
        ]
      : []),
    ...(goals.length === 0 && !colors ? ["No change to your goals."] : []),
    ...goals.map(
      ({ goal, from, to, aim }) =>
        `${goalName(goal)}: ${from} to ${to}, aim about ${aim}.`,
    ),
    ...solves.map((problem) => `Fixes: ${problem}`),
    ...causes.map((problem) => `New problem: ${problem}`),
  ];
}
