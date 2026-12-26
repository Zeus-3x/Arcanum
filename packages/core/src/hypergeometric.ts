/** Drawing `draws` cards without replacement from a deck holding `successes` cards of interest. */
export interface Draw {
  deckSize: number;
  successes: number;
  draws: number;
}

function choose(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  let result = 1n;
  for (let i = 1; i <= k; i++) {
    result = (result * BigInt(n - k + i)) / BigInt(i);
  }
  return result;
}

function assertValid({ deckSize, successes, draws }: Draw): void {
  for (const value of [deckSize, successes, draws]) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError("Draw values must be non-negative integers");
    }
  }
  if (successes > deckSize || draws > deckSize) {
    throw new RangeError("Successes and draws cannot exceed deck size");
  }
}

// Keeps the arithmetic exact until one final conversion.
const SCALE = 10n ** 18n;
const ratio = (part: bigint, whole: bigint) =>
  Number((part * SCALE) / whole) / Number(SCALE);

const waysToHit = ({ deckSize, successes, draws }: Draw, hits: number) =>
  choose(successes, hits) * choose(deckSize - successes, draws - hits);

export function probabilityOfExactly(draw: Draw, hits: number): number {
  assertValid(draw);
  return ratio(waysToHit(draw, hits), choose(draw.deckSize, draw.draws));
}

export function probabilityOfAtLeast(draw: Draw, minimum: number): number {
  assertValid(draw);
  let ways = 0n;
  for (let hits = Math.max(0, minimum); hits <= draw.draws; hits++) {
    ways += waysToHit(draw, hits);
  }
  return ratio(ways, choose(draw.deckSize, draw.draws));
}
