import type { Candidate, Color } from "@arcanum/core";
import { catalogDate, type Database, findCandidates } from "@arcanum/db";

const ALL_COLORS: Color[] = ["W", "U", "B", "R", "G"];
/** Cards released today and new tags show up after this long at most. */
const MAX_AGE = 5 * 60_000;

/** Remembers one answer for each database, while `versionOf` stays the same. Everyone who asks meanwhile shares it. */
export function remember<Key extends object, Value>(
  load: (key: Key) => Promise<Value>,
  versionOf: (key: Key) => Promise<unknown>,
  maxAge: number,
): (key: Key) => Promise<Value> {
  const known = new WeakMap<
    Key,
    { version: unknown; at: number; value: Promise<Value> }
  >();
  return async (key) => {
    const version = await versionOf(key);
    const last = known.get(key);
    if (last && last.version === version && Date.now() - last.at < maxAge)
      return last.value;
    const entry = { version, at: Date.now(), value: load(key) };
    known.set(key, entry);
    entry.value.catch(() => {
      if (known.get(key) === entry) known.delete(key);
    });
    return entry.value;
  };
}

/** Reading these takes most of a second and 70 MB, and they are the same for every deck and player. */
const everyCard = remember(
  (db: Database) => findCandidates(db, ALL_COLORS),
  async (db) => (await catalogDate(db))?.getTime(),
  // Tests change the cards all the time.
  process.env.NODE_ENV === "test" ? 0 : MAX_AGE,
);

/** Every card that fits a color identity. They are shared, so never change them. */
export async function candidatesIn(
  db: Database,
  identity: readonly Color[] = ALL_COLORS,
): Promise<readonly Candidate[]> {
  const all = await everyCard(db);
  return identity.length === ALL_COLORS.length
    ? all
    : all.filter(({ card }) =>
        card.colorIdentity.every((color) =>
          (identity as readonly string[]).includes(color),
        ),
      );
}
