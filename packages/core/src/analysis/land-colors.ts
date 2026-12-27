import { COLORS, deckFaces, hasType } from "../commander/card-facts.ts";
import type { Color, RulesCard } from "../commander/types.ts";

export type ManaColor = Color | "C";

const BASIC_TYPES: Record<string, Color> = {
  Plains: "W",
  Island: "U",
  Swamp: "B",
  Mountain: "R",
  Forest: "G",
};
const typeWords = (line: string) => line.split(/[^\w']+/);

/** Faces you can play as a land. A land with a land on the back gives you the choice. */
const landFaces = (card: RulesCard) =>
  (card.layout === "modal_dfc" ? card.faces : deckFaces(card)).filter((face) =>
    typeWords(face.typeLine).includes("Land"),
  );

/** A spell with a land on the back, such as Malakir Rebirth. */
export const isSpellOrLand = (card: RulesCard) =>
  !hasType(card, "Land") && landFaces(card).length > 0;

export interface LandColors {
  /** Colors the land itself can make. A land that makes any color lists all five. */
  always: Set<ManaColor>;
  /** Colors it makes only for some spells, or only when something else is true. */
  sometimes: Set<ManaColor>;
}

const CONDITION =
  /spend this mana only|activate only|could produce|among |exiled|unless|if you control/i;

/** Reads a land's own mana abilities. Lands that search for other lands are handled by `searchedColors`. */
export function landColors(
  card: RulesCard,
  identity: readonly Color[],
): LandColors {
  const always = new Set<ManaColor>();
  const sometimes = new Set<ManaColor>();
  for (const face of landFaces(card)) {
    for (const word of typeWords(face.typeLine))
      if (BASIC_TYPES[word]) always.add(BASIC_TYPES[word]);
    // Urborg, Tomb of Yawgmoth. Its effect on your other lands is not counted.
    const [, everyLand = ""] =
      /^Each land is an? (\w+) in addition/m.exec(face.oracleText) ?? [];
    if (BASIC_TYPES[everyLand]) always.add(BASIC_TYPES[everyLand]);
    // Quoted abilities belong to something else, and reminder text repeats the land types.
    const lines = face.oracleText
      .replace(/\([^()]*\)/g, "")
      .replace(/"[^"]*"/g, "")
      .split("\n");
    for (const line of lines) {
      const found = CONDITION.test(line) ? sometimes : always;
      for (const [, mana = ""] of line.matchAll(/\badds? ([^.]*)/gi)) {
        for (const [, symbol = ""] of mana.matchAll(/\{([WUBRGC])\}/g))
          found.add(symbol as ManaColor);
        if (/color identity/.test(mana))
          for (const color of identity) found.add(color);
        else if (/\bcolors?\b|any type/.test(mana))
          for (const color of COLORS) found.add(color);
      }
    }
  }
  for (const color of always) sometimes.delete(color);
  return { always, sometimes };
}

/** Whether a land can put another land from the library onto the battlefield, such as a fetch land. */
export function canSearchFor(card: RulesCard, target: RulesCard): boolean {
  const targetWords = landFaces(target)
    .slice(0, 1)
    .flatMap((face) => typeWords(face.typeLine));
  return landFaces(card).some((face) =>
    [
      ...face.oracleText.matchAll(
        /search your library for ([^.]*?)\bcards?\b([^.]*)/gi,
      ),
    ].some(([, first = "", rest = ""]) => {
      if (!/onto the battlefield/.test(rest)) return false;
      // Krosan Verge finds "a Forest card and a Plains card".
      const wanted = typeWords(`${first} ${rest.split(/\bput\b/)[0]}`);
      if (wanted.includes("basic") && !targetWords.includes("Basic"))
        return false;
      const types = wanted.filter((word) => word in BASIC_TYPES);
      return types.length > 0
        ? types.some((type) => targetWords.includes(type))
        : wanted.includes("land") && targetWords.includes("Land");
    }),
  );
}
