import type { ReactNode } from "react";

const NAMES: Record<string, string> = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
  C: "colorless",
  T: "tap",
  Q: "untap",
  S: "snow",
  E: "energy",
  P: "or 2 life",
};

const TAP = (
  <g fill="none" stroke="currentColor" strokeWidth="2.6">
    <path d="M6 16.5A6.6 6.6 0 1 1 18 14" />
    <path d="M21.5 11 17.6 16.4 13.6 11Z" fill="currentColor" stroke="none" />
  </g>
);
/** Our own simple drawings of what each symbol stands for: sun, drop, skull, flame, tree and so on. */
const DRAWINGS: Record<string, ReactNode> = {
  W: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path
        d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </>
  ),
  U: (
    <path d="M12.6 2.5c.4 4.3 5.9 6.9 5.9 12.2A6.5 6.5 0 0 1 12 21.3a6.5 6.5 0 0 1-6.5-6.6c0-4.9 5.4-7 7.1-12.2Z" />
  ),
  B: (
    <path
      fillRule="evenodd"
      d="M12 3c-5 0-8.3 3.2-8.3 7.4 0 2.5 1.2 4.3 3 5.4v3.1c0 .9.7 1.6 1.6 1.6h.9v-2h1.4v2h2.8v-2h1.4v2h.9c.9 0 1.6-.7 1.6-1.6v-3.1c1.8-1.1 3-2.9 3-5.4C20.3 6.2 17 3 12 3ZM8.4 13.4a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4Zm7.2 0a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4ZM12 13.6l1.2 2.3h-2.4Z"
    />
  ),
  R: (
    <path d="M13.2 2.2c.7 3.5-1.5 5.2-3.2 7.3-.3-1-.8-1.7-1.6-2.2.2 2.4-3 4.2-3 8 0 3.9 3 6.5 6.7 6.5s6.7-2.6 6.7-6.3c0-2.7-1.5-4.3-2.6-6-.2 1.2-.7 2-1.6 2.5.8-3.3 1.2-6.7-1.4-9.8Z" />
  ),
  G: (
    <path d="M12 2.3a4.7 4.7 0 0 0-4.6 3.9 4.3 4.3 0 0 0-1.2 8.2c1.3.5 3 .3 4.2-.6l-.5 5.4-2.9 2.2h10l-2.9-2.2-.5-5.4c1.2.9 2.9 1.1 4.2.6a4.3 4.3 0 0 0-1.2-8.2A4.7 4.7 0 0 0 12 2.3Z" />
  ),
  C: (
    <path
      fillRule="evenodd"
      d="M12 2.5 20.5 12 12 21.5 3.5 12Zm0 5L8 12l4 4.5 4-4.5Z"
    />
  ),
  S: (
    <path
      d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  ),
  E: <path d="M14 2 5 13.5h5.5L9 22l10-12.5h-6Z" />,
  P: (
    <g fill="none" stroke="currentColor" strokeWidth="2.4">
      <ellipse cx="12" cy="12" rx="5.5" ry="5" />
      <path d="M12 3v18" strokeLinecap="round" />
    </g>
  ),
  T: TAP,
  Q: <g transform="rotate(180 12 12)">{TAP}</g>,
};
/** Colors with a background of their own, set in the styles. */
const isColor = (part: string) => /^[WUBRG]$/.test(part);

function Part({ part }: { part: string }) {
  const drawing = DRAWINGS[part];
  return drawing ? (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {drawing}
    </svg>
  ) : (
    part
  );
}

function ManaSymbol({ symbol }: { symbol: string }) {
  // Such as {W}, {2/R}, {G/U}, {B/P} for black or 2 life, and {G/U/P}.
  const parts = symbol.split("/");
  const [first = "", second = ""] = parts;
  if (parts.length === 1 || (second === "P" && isColor(first)))
    return (
      <span data-mana={first}>
        <Part part={second || first} />
      </span>
    );
  return (
    <span className="split">
      <span data-mana={first}>
        <Part part={first} />
      </span>
      <span data-mana={second}>
        <Part part={second} />
      </span>
    </span>
  );
}

const nameOf = (symbol: string) => {
  const names = symbol.split("/").map((part) => NAMES[part] ?? part);
  return names.join(" or ").replace("or or", "or");
};

/** Mana symbols such as "{2}{R}". Each has its own shape, so color is never the only clue. */
export function Mana({ cost }: { cost: string }) {
  const symbols = [...cost.matchAll(/\{([^}]+)\}/g)].map(
    (match) => match[1] ?? "",
  );
  if (symbols.length === 0) return null;
  return (
    <span
      className="mana"
      role="img"
      aria-label={`Mana: ${symbols.map(nameOf).join(", ")}`}
    >
      {symbols.map((symbol, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: symbols repeat and never reorder
        <ManaSymbol key={index} symbol={symbol} />
      ))}
    </span>
  );
}

/** Rules text with its symbols drawn, as on the card. */
export function RulesText({ text }: { text: string }) {
  return text.split(/((?:\{[^}]+\})+)/).map((part, index) =>
    part.startsWith("{") ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never reorder
      <Mana key={index} cost={part} />
    ) : (
      part
    ),
  );
}
