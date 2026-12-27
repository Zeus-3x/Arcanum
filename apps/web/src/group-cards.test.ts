import { expect, it } from "vitest";
import { GROUPS, groupOf } from "./group-cards.ts";

it.each([
  ["Artifact Creature — Golem", "Creatures"],
  ["Land Creature — Forest Dryad", "Lands"],
  ["Sorcery // Land", "Sorceries"],
  ["Legendary Enchantment Artifact", "Artifacts"],
  ["", "Other"],
])("groups %j", (typeLine, group) => {
  expect(groupOf(typeLine)).toBe(group);
  expect(GROUPS).toContain(group);
});
