import { expect, it } from "vitest";
import { parseCardSearch } from "./card-search-params.ts";

const parse = (query: string) => parseCardSearch(new URLSearchParams(query));

it("reads every filter", () => {
  expect(
    parse(
      "name=sol+ring&type=artifact&text=add&identity=wuw&minManaValue=0&maxManaValue=3&commander=true&includeNotLegal=false&owned=true&page=3",
    ),
  ).toEqual({
    ok: true,
    page: 3,
    owned: true,
    search: {
      name: "sol ring",
      type: "artifact",
      text: "add",
      identity: ["W", "U"],
      minManaValue: 0,
      maxManaValue: 3,
      commander: true,
      includeNotLegal: false,
      limit: 60,
      offset: 120,
    },
  });
});
it("treats C as colorless, and an empty value as no filter", () => {
  expect(parse("identity=C")).toMatchObject({ search: { identity: [] } });
  const empty = parse("identity=&name=&minManaValue=");
  expect(empty).toEqual({
    ok: true,
    page: 1,
    owned: false,
    search: { limit: 60, offset: 0 },
  });
});
it.each([
  ["identity=WX", "identity"],
  ["minManaValue=-1", "minManaValue"],
  ["maxManaValue=1e9", "maxManaValue"],
  ["commander=yes", "commander"],
  ["page=0", "page"],
  ["page=99999", "page"],
  [`name=${"a".repeat(101)}`, "name"],
  ["name=a%00", "name"],
  ["nmae=ring", "nmae"],
  ["name=a&name=b", "name"],
])("refuses %s", (query, field) => {
  const result = parse(query);
  expect(result.ok ? [] : Object.keys(result.errors)).toEqual([field]);
});
