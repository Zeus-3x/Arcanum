import type { Role, RoleAnalysis, RoleCount } from "@arcanum/core";

const NAMES: Record<Role, string> = {
  ramp: "Ramp",
  card_draw: "Card draw",
  spot_removal: "Single removal",
  sweeper: "Board wipes",
  card_selection: "Card selection",
  tutor: "Tutors",
  recursion: "Recursion",
  stack_interaction: "Counterspells",
  protection: "Protection",
  graveyard_interaction: "Graveyard hate",
  land_interaction: "Land removal",
  resource_denial: "Taxes and limits",
  burst_mana: "Burst mana",
  cost_reduction: "Cost reduction",
  sacrifice_outlet: "Sacrifice outlets",
  token_maker: "Token makers",
  mana_sink: "Mana sinks",
  finisher: "Finishers",
};

/** What the deck's cards do, beside general goals. */
export function RoleReport({
  analysis: { roles, untagged, suggestedLands },
  lands,
  nameOf,
}: {
  analysis: RoleAnalysis;
  lands: number;
  nameOf: (oracleId: string) => string;
}) {
  // Judging half a deck would only repeat that it is unfinished.
  const finished = suggestedLands !== undefined;
  const row = ({ role, count, cards, goal }: RoleCount) => (
    <li key={role}>
      <details>
        <summary>
          {NAMES[role]}: {count}{" "}
          {goal && (
            <Advice count={count} goal={goal} finished={finished}>
              {`aim for about ${goal.aim}, usually ${goal.min} to ${goal.max}`}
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
      <ul>
        {suggestedLands && (
          <li>
            Lands: {lands}{" "}
            <Advice count={lands} goal={suggestedLands} finished>
              {`suggested ${suggestedLands.min} to ${suggestedLands.max}`}
            </Advice>
          </li>
        )}
        {roles.filter(({ goal }) => goal).map(row)}
      </ul>
      {others.length > 0 && (
        <>
          <h3>Also in this deck</h3>
          <ul>{others.map(row)}</ul>
        </>
      )}
      {untagged.length > 0 && (
        <p className="note">
          Not known yet for: {untagged.map(nameOf).sort().join(", ")}.
        </p>
      )}
      <p className="note">
        Roles come from Scryfall’s community tags, and some are wrong. A card
        can have several. The numbers are general starting points, not rules: a
        deck built around a theme often needs something else.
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
