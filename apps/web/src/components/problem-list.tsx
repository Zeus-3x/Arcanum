import type { Problem } from "@arcanum/core";

const SHOWN = 6;

/** The main weak spots of a full deck, with a way to fix each. */
export function ProblemList({
  problems,
  nameOf,
}: {
  problems: Problem[];
  nameOf: (oracleId: string) => string;
}) {
  return (
    <section className="problems" aria-label="Worth a look">
      <h2>Worth a look</h2>
      {problems.length === 0 ? (
        <p>
          No warning signs in the mana, answers or win conditions. That does not
          prove the deck is strong, only that nothing stands out.
        </p>
      ) : (
        <ul>
          {problems.map(({ message, advice, cards }) => (
            <li key={message}>
              <b>{message}</b> {advice}
              {cards.length > 0 && (
                <small>
                  {" "}
                  Cards: {cards.slice(0, SHOWN).map(nameOf).join(", ")}
                  {cards.length > SHOWN && ` and ${cards.length - SHOWN} more`}.
                </small>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
