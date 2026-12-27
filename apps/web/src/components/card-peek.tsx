import {
  createContext,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import type { CardView } from "../card-view.ts";
import { CardImage } from "./card-image.tsx";
import { CardText } from "./card-text.tsx";

const WIDTH = 520;
const HEIGHT = 340;
const GAP = 12;

interface Peek {
  card: CardView;
  left: number;
  top: number;
}
const PeekContext = createContext<(peek: Peek | undefined) => void>(() => {});

/** Shows a card's picture and text beside whatever the mouse is on. Clicking opens the full details instead. */
export function CardPeek({ children }: { children: ReactNode }) {
  const [peek, setPeek] = useState<Peek>();
  useEffect(() => {
    if (!peek) return;
    const hide = () => setPeek(undefined);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("keydown", hide, true);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("keydown", hide, true);
    };
  }, [peek]);
  return (
    <PeekContext value={setPeek}>
      {children}
      {peek && (
        <div
          className="peek"
          aria-hidden
          style={{ left: peek.left, top: peek.top, width: WIDTH }}
        >
          <CardImage key={peek.card.oracleId} card={peek.card} size="normal" />
          <div>
            <CardText card={peek.card} />
          </div>
        </div>
      )}
    </PeekContext>
  );
}

/** Give these to the element that stands for the card. Touch screens have no hovering, so they are left out. */
export function usePeek() {
  const setPeek = useContext(PeekContext);
  return (card: CardView | undefined) => ({
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (!card || event.pointerType !== "mouse") return;
      const box = event.currentTarget.getBoundingClientRect();
      const right = box.right + GAP;
      const left =
        right + WIDTH <= window.innerWidth
          ? right
          : box.left - GAP - WIDTH >= 0
            ? box.left - GAP - WIDTH
            : undefined;
      // Without room beside it, the card would cover what the player points at.
      if (left === undefined) return;
      setPeek({
        card,
        left,
        top: Math.max(GAP, Math.min(box.top, window.innerHeight - HEIGHT)),
      });
    },
    onPointerLeave: () => setPeek(undefined),
  });
}
