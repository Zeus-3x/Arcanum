/** In the order they are checked, so a creature land counts as a land. */
const TYPES = [
  ["Land", "Lands"],
  ["Creature", "Creatures"],
  ["Planeswalker", "Planeswalkers"],
  ["Battle", "Battles"],
  ["Instant", "Instants"],
  ["Sorcery", "Sorceries"],
  ["Artifact", "Artifacts"],
  ["Enchantment", "Enchantments"],
] as const;

/** The deck section a card is shown under, from its front face. */
export function groupOf(typeLine: string): string {
  const words = (typeLine.split(" // ")[0] ?? "").split(" ");
  return TYPES.find(([type]) => words.includes(type))?.[1] ?? "Other";
}

/** Lands last, as players usually list them. */
export const GROUPS: readonly string[] = [
  ...TYPES.slice(1).map(([, group]) => group),
  "Lands",
  "Other",
];
