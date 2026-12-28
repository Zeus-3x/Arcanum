import type { Color } from "@arcanum/core";
import type { CardSearch } from "@arcanum/db";
import { z } from "zod";

export const PAGE_SIZE = 60;

const words = z
  .string()
  .trim()
  .max(100)
  // PostgreSQL cannot store this character, so it would be a server error.
  .refine((value) => !value.includes("\0"), "Contains an invalid character")
  .optional();
const manaValue = z
  .string()
  .regex(/^\d{1,3}$/, "Must be a whole number")
  .transform(Number)
  .optional();
const flag = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .optional();

const schema = z.strictObject({
  name: words,
  type: words,
  text: words,
  /** Color letters, such as "WU", or "C" for colorless. */
  identity: z
    .string()
    .regex(
      /^([WUBRG]{1,5}|C)$/i,
      'Use letters from WUBRG, or "C" for colorless',
    )
    .transform((value) =>
      value.toUpperCase() === "C"
        ? []
        : ([...new Set(value.toUpperCase())] as Color[]),
    )
    .optional(),
  minManaValue: manaValue,
  maxManaValue: manaValue,
  commander: flag,
  includeNotLegal: flag,
  includeUpcoming: flag,
  /** Only cards in the player's collection. */
  owned: flag,
  /** By name unless asked otherwise. */
  sort: z.enum(["newest"]).optional(),
  page: z
    .string()
    .regex(/^[1-9]\d{0,3}$/, "Must be a number from 1 to 9999")
    .transform(Number)
    .default(1),
});

export type ParsedSearch =
  | { ok: true; page: number; owned: boolean; search: CardSearch }
  | { ok: false; errors: Record<string, string> };

/** Reads a search from a URL. Empty values count as absent, so plain HTML forms work. */
export function parseCardSearch(params: URLSearchParams): ParsedSearch {
  const errors: Record<string, string> = {};
  const given: [string, string][] = [];
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    if (values.length > 1) errors[key] = "Given more than once";
    else if (values[0]) given.push([key, values[0]]);
  }
  const parsed = schema.safeParse(Object.fromEntries(given));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys")
        for (const key of issue.keys) errors[key] = "Unknown parameter";
      else errors[String(issue.path[0])] = issue.message;
    }
  }
  if (!parsed.success || Object.keys(errors).length > 0)
    return { ok: false, errors };
  const { page, owned = false, ...search } = parsed.data;
  return {
    ok: true,
    page,
    owned,
    search: { ...search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
  };
}
