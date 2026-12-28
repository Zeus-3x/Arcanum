import {
  type Color,
  type CommanderReason,
  type SuggestedCommander,
  suggestCommanders,
  THEME_IDS,
  THEMES,
} from "@arcanum/core";
import {
  cheapestUsd,
  type Database,
  hasCardTags,
  ownedCounts,
} from "@arcanum/db";
import { z } from "zod";
import { candidatesIn } from "./candidates.ts";
import type { CardView } from "./card-view.ts";
import { tagName } from "./explain-reason.ts";
import { viewCards } from "./find-swaps.ts";
import { MOST_FAVORITES } from "./most-favorites.ts";

const MOST = 30;

export const commanderQuery = z.strictObject({
  /** Cards the deck should have, by Oracle ID. */
  card: z.array(z.uuid()).max(MOST_FAVORITES),
  theme: z.enum(THEME_IDS).optional(),
  /** Color letters, such as "WU". */
  identity: z
    .string()
    .regex(/^[WUBRG]{1,5}$/)
    .transform((value) => [...new Set(value)] as Color[])
    .optional(),
  /** Find commanders that the player's cards fit. */
  collection: z.literal("true").optional(),
  /** Suggest only commanders the player owns. */
  owned: z.literal("true").optional(),
});

export type CommanderView = CardView & {
  owned: number;
  usd: number | null;
  why: string[];
};
export type CommandersView =
  | {
      /** The partner leads the deck too. */
      commanders: (CommanderView & { partner?: CommanderView })[];
      /** Something to know about all of them. */
      note?: string;
    }
  | { message: string };

/** Commanders for what the player wants, each with the reasons. */
export async function findCommanders(
  db: Database,
  ownerId: string | undefined,
  { card, theme, identity, collection, owned }: z.infer<typeof commanderQuery>,
): Promise<CommandersView> {
  if (!(await hasCardTags(db)))
    return {
      message:
        "Suggestions need card tags, which have not been downloaded yet.",
    };
  const candidates = await candidatesIn(db);
  const counts = ownerId
    ? await ownedCounts(
        db,
        ownerId,
        candidates.map((candidate) => candidate.card.oracleId),
      )
    : new Map<string, number>();
  const mine = new Set(
    [...counts].flatMap(([id, copies]) => (copies > 0 ? [id] : [])),
  );
  const names = new Map(
    candidates.map((each) => [each.card.oracleId, each.card.name]),
  );
  if (card.some((id) => !names.has(id)))
    return {
      message: "One of your cards cannot be in a paper Commander deck.",
    };
  const all = suggestCommanders(
    candidates,
    {
      favorites: card,
      theme,
      colors: identity,
      collection: collection && mine,
      only: owned && mine,
    },
    Number.POSITIVE_INFINITY,
  );
  if (all.length === 0)
    return {
      message:
        "No commander fits all of this. Try more colors, fewer cards or commanders you do not own.",
    };
  const linked = all.filter(({ reasons }) => reasons.length > 0);
  const best = (linked.length > 0 ? linked : all).slice(0, MOST);
  const ids = best.flatMap(({ oracleId, partner }) =>
    partner ? [oracleId, partner.oracleId] : [oracleId],
  );
  const [views, usd] = await Promise.all([
    viewCards(
      db,
      ids.map((oracleId) => ({ oracleId })),
    ),
    cheapestUsd(db, ids),
  ]);
  const show = ({ oracleId, reasons }: SuggestedCommander) => {
    const view = views.get(oracleId);
    return (
      view && {
        ...view,
        owned: counts.get(oracleId) ?? 0,
        usd: usd.get(oracleId) ?? null,
        why: explainCommander(
          reasons,
          (id) => names.get(id)?.split(" // ")[0] ?? "that card",
        ),
      }
    );
  };
  return {
    commanders: best.flatMap((suggestion) => {
      const first = show(suggestion);
      const partner = suggestion.partner && show(suggestion.partner);
      if (!first || (suggestion.partner && !partner)) return [];
      return [{ ...first, ...(partner && { partner }) }];
    }),
    ...(linked.length === 0 &&
      (card.length > 0 || theme || collection) && {
        note: "No commander has a clear link to this. These allow the colors.",
      }),
  };
}

/** The most plans to name, so that the reasons stay short. */
const MOST_PLANS = 3;

/** The reasons to pick a commander, as sentences. Cards that fit it in the same way share one. */
export function explainCommander(
  reasons: readonly CommanderReason[],
  nameOf: (oracleId: string) => string,
): string[] {
  const together = new Map<string, string[]>();
  for (const reason of reasons)
    if (reason.kind === "card") {
      const ways =
        reason.links.length > 0
          ? reason.links.map(
              ({ commander, plan }) =>
                `${commander === "rewards" ? "Rewards" : "Helps with"} ${plan}`,
            )
          : reason.tags.length > 0
            ? [`About ${reason.tags.map(tagName).join(", ")}`]
            : [];
      for (const way of ways)
        together.set(way, [
          ...(together.get(way) ?? []),
          nameOf(reason.oracleId),
        ]);
    }
  return [
    ...reasons.flatMap((reason) =>
      reason.kind === "favorite"
        ? ["You asked for this card, and it can lead the deck."]
        : [],
    ),
    ...[...together]
      .sort(([, a], [, b]) => b.length - a.length)
      .slice(0, MOST_PLANS)
      .map(([way, names]) => `${way}, which suits ${LIST.format(names)}.`),
    ...reasons.flatMap((reason) => {
      if (reason.kind === "theme")
        return [`Fits the theme ${THEMES[reason.theme].name}.`];
      if (reason.kind === "colors")
        return [
          `Adds ${LIST.format(reason.colors.map((color) => COLOR_NAMES[color]))}, which your cards need.`,
        ];
      if (reason.kind !== "collection") return [];
      const { count, plans } = reason;
      return [
        `${count} of your cards ${count === 1 ? "fits" : "fit"}${plans.length > 0 ? `, mostly for ${LIST.format(plans)}` : ""}.`,
      ];
    }),
  ];
}
const LIST = new Intl.ListFormat("en");
const COLOR_NAMES: Record<Color, string> = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
};
