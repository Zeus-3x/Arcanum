import {
  type Goal,
  type RoleAnalysis,
  THEMES,
  type Theme,
  type ThemeId,
} from "@arcanum/core";
import { ROLE_NAMES } from "../role-names.ts";

/** What the deck's cards do, beside general goals. */
export function RoleReport({
  analysis: { parts, roles, untagged, suggestedLands },
  theme: themeId,
  lands,
  nameOf,
}: {
  analysis: RoleAnalysis;
  theme: ThemeId | undefined;
  lands: number;
  nameOf: (oracleId: string) => string;
}) {
  // Judging half a deck would only repeat that it is unfinished.
  const finished = suggestedLands !== undefined;
  const theme: Theme | undefined = themeId && THEMES[themeId];
  const row = (
    name: string,
    { count, cards, goal }: { count: number; cards: string[]; goal?: Goal },
  ) => (
    <li key={name}>
      <details>
        <summary>
          {name}: {count}{" "}
          {goal && (
            <Advice count={count} goal={goal} finished={finished}>
              {`aim for about ${goal.aim}, ${goal.min} to ${goal.max} is fine`}
            </Advice>
          )}
          {goal && <Meter count={count} goal={goal} />}
        </summary>
        <p>
          {cards.length > 0
            ? cards.map(nameOf).sort().join(", ")
            : "No cards yet."}
        </p>
      </details>
    </li>
  );
  const others = roles.filter(({ goal }) => !goal);
  return (
    <section className="role-report" aria-label="What your cards do">
      <h2>What your cards do</h2>
      {theme && (
        <p>
          {theme.summary} Watch out for {theme.weakness}.
          {theme.needsCommander &&
            " This plan leans heavily on your commander, so include ways to protect it or win without it."}
        </p>
      )}
      <ul>
        {suggestedLands && (
          <li>
            Lands: {lands}{" "}
            <Advice count={lands} goal={suggestedLands} finished>
              {`suggested ${suggestedLands.min} to ${suggestedLands.max}`}
            </Advice>
          </li>
        )}
        {parts.map((part) => row(part.name, part))}
        {roles
          .filter(({ goal }) => goal)
          .map((role) => row(ROLE_NAMES[role.role], role))}
      </ul>
      {others.length > 0 && (
        <>
          <h3>Also in this deck</h3>
          <ul>{others.map((role) => row(ROLE_NAMES[role.role], role))}</ul>
        </>
      )}
      {untagged.length > 0 && (
        <p className="note">
          Not known yet for: {untagged.map(nameOf).sort().join(", ")}.
        </p>
      )}
      <p className="note">
        Roles come from Scryfall’s community tags, and some are wrong. A card
        can have several.{" "}
        {theme
          ? "The numbers are starting points for this theme, not rules."
          : "The numbers are general starting points, not rules. Choose a theme for closer advice."}
      </p>
    </section>
  );
}

/** The filled part is what the deck has, and the outline a good amount. The words beside it say the same. */
function Meter({ count, goal: { min, max } }: { count: number; goal: Goal }) {
  const share = (n: number) => `${(n / (Math.max(max, count) * 1.05)) * 100}%`;
  return (
    <span
      className="meter"
      data-off={count < min || count > max || undefined}
      aria-hidden
    >
      <i style={{ width: share(count) }} />
      <u style={{ left: share(min), width: share(max - min) }} />
    </span>
  );
}

function Advice({
  count,
  goal: { min, max },
  finished,
  children,
}: {
  count: number;
  goal: { min: number; max: number };
  finished: boolean;
  children: string;
}) {
  const verdict = !finished
    ? ""
    : count < min
      ? "Low: "
      : count > max
        ? "High: "
        : "";
  return (
    <small className={verdict ? "off" : undefined}>
      {verdict}
      {children}
    </small>
  );
}
