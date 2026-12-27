import type { ColorNeed, ManaAnalysis } from "@arcanum/core";
import { Mana } from "./mana.tsx";

const NAMES = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
};
const percent = (chance: number) =>
  chance > 0.99 && chance < 1 ? "over 99%" : `${Math.round(chance * 100)}%`;
const landWord = (count: number) => (count === 1 ? "land" : "lands");

/** Mana curve, land count and color sources for the whole deck. */
export function ManaReport({
  mana,
  nameOf,
}: {
  mana: ManaAnalysis;
  nameOf: (oracleId: string) => string;
}) {
  const tallest = Math.max(1, ...mana.curve);
  const last = mana.curve.length - 1;
  return (
    <section className="mana-report" aria-label="Mana">
      <h2>
        Mana: {mana.lands} {landWord(mana.lands)}, average cost{" "}
        {mana.averageManaValue.toFixed(1)}
      </h2>
      {mana.spellsWithLandBack > 0 && (
        <p className="note">
          Plus {mana.spellsWithLandBack}{" "}
          {mana.spellsWithLandBack === 1 ? "spell" : "spells"} with a land on
          the back, not counted as {landWord(mana.spellsWithLandBack)}.
        </p>
      )}
      <table className="curve">
        <caption>Cards by mana cost, without lands</caption>
        <thead className="hidden">
          <tr>
            <th scope="col">Mana cost</th>
            <th scope="col">Cards</th>
          </tr>
        </thead>
        <tbody>
          {mana.curve.map((count, cost) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the position is the mana cost
            <tr key={cost}>
              <th scope="row">{cost === last ? `${cost}+` : cost}</th>
              <td>
                {count > 0 && (
                  <i style={{ width: `${(count / tallest) * 85}%` }} />
                )}
                {count}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Colors</h3>
      <ul className="color-needs">
        {mana.colors.map((need) => (
          <li key={need.color}>
            <Mana cost={`{${need.color}}`} />{" "}
            <b>
              {NAMES[need.color]}: {need.lands} {landWord(need.lands)}
            </b>
            {need.conditional > 0 && ` and ${need.conditional} with conditions`}
            {need.hardest && <Hardest hardest={need.hardest} nameOf={nameOf} />}
          </li>
        ))}
      </ul>
      {mana.landDrops.length > 0 ? (
        <>
          <h3>Chance of a land every turn</h3>
          <p>
            {mana.landDrops
              .map(({ turn, chance }) => `Turn ${turn}: ${percent(chance)}`)
              .join(" · ")}
          </p>
          <p className="note">
            These odds count lands only. Mana rocks, card draw and lands that
            enter tapped are left out. A land every turn assumes you keep hands
            with 2 to 5 lands and mulligan once for free. The goals, 90% up to
            turn 3 and 85% after, are our choice.
          </p>
        </>
      ) : (
        <p className="note">Odds appear once the deck has 100 cards.</p>
      )}
    </section>
  );
}

function Hardest({
  hardest: { oracleId, turn, chance, goal, landsForGoal },
  nameOf,
}: {
  hardest: NonNullable<ColorNeed["hardest"]>;
  nameOf: (oracleId: string) => string;
}) {
  const short = chance < goal;
  return (
    <p className={short ? "short" : undefined}>
      {short ? "Below goal. " : "On target. "}
      Hardest card: {nameOf(oracleId)}, {percent(chance)} to have the color on
      turn {turn} if you have {turn} {landWord(turn)}.
      {short &&
        (landsForGoal === undefined
          ? ` No number of lands reaches ${percent(goal)}.`
          : ` ${percent(goal)} takes ${landsForGoal} lands of this color.`)}
    </p>
  );
}
