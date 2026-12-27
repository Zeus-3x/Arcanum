import { THEME_IDS, THEMES, type ThemeId } from "@arcanum/core";

export function ThemePicker({
  theme,
  label,
  onTheme,
}: {
  theme: ThemeId | undefined;
  label: string;
  onTheme: (theme: ThemeId | null) => void;
}) {
  return (
    <select
      className="theme"
      aria-label={label}
      value={theme ?? ""}
      onChange={(event) =>
        onTheme((event.target.value || null) as ThemeId | null)
      }
    >
      <option value="">No theme</option>
      {THEME_IDS.map((id) => (
        <option key={id} value={id}>
          {THEMES[id].name}
        </option>
      ))}
    </select>
  );
}
