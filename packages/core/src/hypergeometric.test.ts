import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Draw,
  probabilityOfAtLeast,
  probabilityOfExactly,
} from "./hypergeometric.ts";

/** Independent check: walk every draw sequence card by card. */
function byRecursion(
  deck: number,
  hitsLeft: number,
  draws: number,
  want: number,
): number {
  if (draws === 0) return want === 0 ? 1 : 0;
  const hit =
    hitsLeft > 0
      ? (hitsLeft / deck) *
        byRecursion(deck - 1, hitsLeft - 1, draws - 1, want - 1)
      : 0;
  const misses = deck - hitsLeft;
  const miss =
    misses > 0
      ? (misses / deck) * byRecursion(deck - 1, hitsLeft, draws - 1, want)
      : 0;
  return hit + miss;
}

const draws: fc.Arbitrary<Draw> = fc
  .integer({ min: 1, max: 120 })
  .chain((deckSize) =>
    fc.record({
      deckSize: fc.constant(deckSize),
      successes: fc.integer({ min: 0, max: deckSize }),
      draws: fc.integer({ min: 0, max: Math.min(10, deckSize) }),
    }),
  );

describe("hypergeometric", () => {
  it("matches a card-by-card calculation", async () => {
    await fc.assert(
      fc.property(draws, fc.integer({ min: 0, max: 10 }), (draw, hits) => {
        expect(probabilityOfExactly(draw, hits)).toBeCloseTo(
          byRecursion(draw.deckSize, draw.successes, draw.draws, hits),
          10,
        );
      }),
    );
  });

  it("matches a value computed separately in Python", () => {
    const draw = { deckSize: 99, successes: 37, draws: 7 };
    expect(probabilityOfAtLeast(draw, 3)).toBeCloseTo(0.5246842417115792, 12);
  });

  it("covers every outcome", async () => {
    await fc.assert(
      fc.property(draws, (draw) => {
        expect(probabilityOfAtLeast(draw, 0)).toBe(1);
      }),
    );
  });

  it("rejects impossible draws", () => {
    expect(() =>
      probabilityOfExactly({ deckSize: 99, successes: 100, draws: 7 }, 1),
    ).toThrow(RangeError);
    expect(() =>
      probabilityOfExactly({ deckSize: 99, successes: 37.5, draws: 7 }, 1),
    ).toThrow(RangeError);
  });
});
