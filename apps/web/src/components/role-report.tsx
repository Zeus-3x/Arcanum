import {
  type Goal,
  type RoleAnalysis,
  THEME_IDS,
  THEMES,
  type Theme,
  type ThemeId,
} from "@arcanum/core";
import { ROLE_NAMES } from "../role-names.ts";

/** What the deck's cards do, beside general goals. */
export function RoleReport({
  analysis: { parts, roles, untagged, suggestedLands },
  theme: themeId,
  onTheme,
  lands,
  nameOf,
}: {
  analysis: RoleAnalysis;
  theme: ThemeId | undefined;
  onTheme: (theme: ThemeId | null) => void;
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
    <details className="role-report">
      <summary>What your cards do</summary>
      <p className="check">
        <label htmlFor="deck-theme">Deck theme</label>{" "}
        <select
          id="deck-theme"
          value={themeId ?? ""}
          onChange={(event) =>
            onTheme((event.target.value || null) as ThemeId | null)
          }
        >
          <option value="">No theme</option>
          {THEME_IDS.map((id) => (
            <option key={id} value={id}>
              {THEMES[id].name}
            </option>
          ))}
        </select>
      </p>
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
    </details>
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
