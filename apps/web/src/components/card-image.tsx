import type { CardView } from "../card-view.ts";

/** The whole card. The name belongs beside it, as the picture is hidden from screen readers. */
export function CardImage({
  card,
  size = "grid",
}: {
  card: CardView;
  size?: "grid" | "normal";
}) {
  const src = card.images[0]?.[size];
  return src ? (
    // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
    <img
      key={src}
      className="face"
      src={src}
      alt=""
      width={488}
      height={680}
      loading="lazy"
    />
  ) : (
    <span className="face" data-name={card.name} aria-hidden />
  );
}

/** Only the art, for compact rows. */
export function CardArt({ card }: { card: CardView | undefined }) {
  const src = card?.images[0]?.art;
  return src ? (
    // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
    <img
      className="art"
      src={src}
      alt=""
      title={card.images[0]?.artist && `Art: ${card.images[0].artist}`}
      loading="lazy"
    />
  ) : (
    <span className="art" aria-hidden />
  );
}
