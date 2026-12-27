import type { CardView } from "../card-view.ts";
import { Mana } from "./mana.tsx";
import { Rulings } from "./rulings.tsx";

export function CardDetails({
  card,
  onClose,
}: {
  card: CardView;
  onClose: () => void;
}) {
  const LEGALITY: Record<string, string> = {
    legal: "Legal in Commander",
    banned: "Banned in Commander",
  };
  return (
    <aside className="details" aria-label="Card details">
      <button type="button" className="close" onClick={onClose}>
        Close
      </button>
      {card.images[0]?.normal && (
        // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
        <img
          key={card.oracleId}
          src={card.images[0].normal}
          alt=""
          width={488}
          height={680}
        />
      )}
      {card.faces.map((face) => (
        <section key={face.name}>
          <h2>
            {face.name} <Mana cost={face.manaCost} />
          </h2>
          <p className="type">
            {face.typeLine}
            {face.stats && ` · ${face.stats}`}
          </p>
          <p className="rules">{face.oracleText}</p>
        </section>
      ))}
      <p className="type">
        {LEGALITY[card.commanderLegality] ?? "Not legal in Commander"}
        {card.gameChanger && " · Game Changer"}
        {card.releasesOn && ` · Not out until ${card.releasesOn}`}
      </p>
      <Rulings key={`rulings ${card.oracleId}`} oracleId={card.oracleId} />
    </aside>
  );
}
