import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { VersionChoice } from "../../app/api/cards/[id]/printings/route.ts";
import type { CardView } from "../card-view.ts";
import { priceText } from "./card-text.tsx";

const FIRST = 12;

/** Every version of a card, to pick one. Give it the card's ID as its key. */
export function Versions({
  card,
  onChoose,
  onReset,
}: {
  card: CardView;
  onChoose: (version: VersionChoice) => void;
  /** Goes back to the usual version. */
  onReset?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<VersionChoice[] | "failed">();
  const [set, setSet] = useState("");
  const [all, setAll] = useState(false);
  const { oracleId, version } = card;
  // Some buttons disappear when pressed, so keyboard users continue from here.
  const summary = useRef<HTMLElement>(null);
  const items = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/cards/${oracleId}/printings`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setVersions((await response.json()).versions);
      })
      .catch(() => {
        if (!controller.signal.aborted) setVersions("failed");
      });
    return () => controller.abort();
  }, [open, oracleId]);

  if (!version) return null;
  const list = Array.isArray(versions) ? versions : [];
  const words = set.trim().toLowerCase();
  const matching = list.filter(({ version: { setName, setCode, number } }) =>
    `${setName} ${setCode} ${number}`.toLowerCase().includes(words),
  );
  const visible = all ? matching : matching.slice(0, FIRST);
  return (
    <details
      className="versions"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={summary}>
        Version: {version.setName} {version.number}
      </summary>
      {versions === "failed" && <p>Could not load the versions.</p>}
      {open && !versions && <p role="status">Loading versions…</p>}
      {list.length > FIRST && (
        <label>
          Find a set
          <input
            type="search"
            value={set}
            onChange={(event) => setSet(event.target.value)}
          />
        </label>
      )}
      {onReset && card.chosen && (
        <button
          type="button"
          onClick={() => {
            summary.current?.focus();
            onReset();
          }}
        >
          Use the usual version
        </button>
      )}
      <ul ref={items}>
        {visible.map((choice) => {
          const { id, setName, number } = choice.version;
          const src = choice.images[0]?.grid;
          return (
            <li key={id}>
              <button
                type="button"
                aria-pressed={id === version.id}
                onClick={() => onChoose(choice)}
              >
                {src ? (
                  // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
                  <img
                    className="face"
                    src={src}
                    alt=""
                    width={488}
                    height={680}
                    loading="lazy"
                  />
                ) : (
                  <span className="face" data-name={card.name} aria-hidden />
                )}
                <span>
                  {id === version.id && "✓ "}
                  {setName} {number}
                </span>
                <small>
                  {choice.released.slice(0, 4)} · {priceText(choice.usd)}
                  {choice.owned > 0 && ` · You own ${choice.owned}`}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > 0 && matching.length === 0 && <p>No version matches.</p>}
      {matching.length > visible.length && (
        <button
          type="button"
          onClick={() => {
            flushSync(() => setAll(true));
            items.current?.children[FIRST]?.querySelector("button")?.focus();
          }}
        >
          Show all {matching.length}
        </button>
      )}
    </details>
  );
}

/** The card as it looks in another version. */
export const inVersion = <T extends CardView>(
  card: T,
  { version, images }: VersionChoice,
): T => ({ ...card, version, images, chosen: true });
