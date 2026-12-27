import type { DeckSummary } from "@arcanum/db";
import Link from "next/link";
import { accentOf } from "../accent.ts";
import type { CardView } from "../card-view.ts";
import { CardImage } from "./card-image.tsx";

export function DeckTile({
  deck,
  leader,
}: {
  deck: DeckSummary;
  leader: CardView | undefined;
}) {
  const { art, artist } = leader?.images[0] ?? {};
  // Scryfall asks for the artist's name beside art without its card.
  const scene = art && artist;
  return (
    <li>
      <Link
        href={`/decks/${deck.id}`}
        className="tile"
        data-accent={accentOf(deck.colorIdentity)}
      >
        {scene ? (
          // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
          <img src={art} alt="" loading="lazy" />
        ) : (
          leader && <CardImage card={leader} />
        )}
        <span>
          <strong>{deck.name}</strong>
          {deck.commanders.length > 0 && (
            <span>{deck.commanders.map(({ name }) => name).join(" and ")}</span>
          )}
          <span>
            {deck.status === "legal"
              ? `✓ Legal, ${deck.size} cards`
              : deck.size < 100
                ? `${deck.size} of 100 cards`
                : `${deck.size} cards, not legal yet`}
          </span>
          <small>
            Changed{" "}
            {deck.updatedAt.toLocaleDateString("en", { dateStyle: "medium" })}
            {scene && ` · Art: ${artist}`}
          </small>
        </span>
        {deck.size < 100 && (
          <i style={{ width: `${deck.size}%` }} aria-hidden />
        )}
      </Link>
    </li>
  );
}
