import { Mana } from "./mana.tsx";

const COLORS = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

/** Picks colors as letters, such as "WU". */
export function ColorButtons({
  colors,
  onColors,
}: {
  colors: string;
  onColors: (colors: string) => void;
}) {
  return (
    <fieldset className="colors">
      <legend>Fits in these colors</legend>
      {Object.entries(COLORS).map(([color, label]) => (
        <button
          key={color}
          type="button"
          aria-label={label}
          aria-pressed={colors.includes(color)}
          onClick={() =>
            onColors(
              colors.includes(color)
                ? colors.replace(color, "")
                : colors + color,
            )
          }
        >
          <Mana cost={`{${color}}`} />
        </button>
      ))}
    </fieldset>
  );
}
