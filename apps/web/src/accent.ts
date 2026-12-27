/** The color a deck is shown in: its first one that is not white, if it has any. */
export const accentOf = (identity: readonly string[]) =>
  ["U", "B", "R", "G", "W"].find((color) => identity.includes(color));
