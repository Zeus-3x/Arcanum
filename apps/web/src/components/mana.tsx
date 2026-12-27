const NAMES: Record<string, string> = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
  C: "colorless",
};

/** Mana symbols such as "{2}{R}". The letter shows as well, so color is never the only clue. */
export function Mana({ cost }: { cost: string }) {
  const symbols = [...cost.matchAll(/\{([^}]+)\}/g)].map(
    (match) => match[1] ?? "",
  );
  if (symbols.length === 0) return null;
  const label = symbols.map((symbol) => NAMES[symbol] ?? symbol).join(", ");
  return (
    <span className="mana" role="img" aria-label={`Mana: ${label}`}>
      {symbols.map((symbol, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: symbols repeat and never reorder
        <span key={index} data-mana={symbol[0]}>
          {symbol.replace("/", "")}
        </span>
      ))}
    </span>
  );
}
