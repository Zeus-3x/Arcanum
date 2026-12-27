import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CsvError, parseCsv, unescapeCell, writeCsv } from "./csv.ts";
import { readCollection } from "./read-collection.ts";

const cells = (text: string) => parseCsv(text).map((row) => row.cells);

describe("CSV", () => {
  it("reads quotes, commas and line breaks inside cells, and counts lines", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n3,\n')).toEqual([
      { line: 1, cells: ["a", "b"] },
      { line: 2, cells: ['x, "y"\nz', "2"] },
      { line: 5, cells: ["3", ""] },
    ]);
  });
  it("detects semicolons and tabs", () => {
    expect(cells('a;"b,c,d,e"\n1;2')).toEqual([
      ["a", "b,c,d,e"],
      ["1", "2"],
    ]);
    expect(cells("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
  it("refuses a quote that never closes", () => {
    expect(() => parseCsv('a\n"b\nc')).toThrow(CsvError);
  });
  it("never writes a cell that starts like a formula", () => {
    expect(writeCsv([["=1+1", "+2 Mace", "@x", "'=1", "ok"]])).toBe(
      "'=1+1,'+2 Mace,'@x,''=1,ok\r\n",
    );
  });
  it("reads back exactly what it writes", async () => {
    const cell = fc.string({
      unit: fc.constantFrom(
        "a",
        ",",
        '"',
        "\n",
        "\r",
        "=",
        "'",
        "+",
        ";",
        "\t",
        " ",
      ),
    });
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constant("id"), cell, cell), { minLength: 1 }),
        (rows) => {
          const text = writeCsv([["h1", "h2", "h3"], ...rows]);
          expect(
            cells(text)
              .slice(1)
              .map((row) => row.map(unescapeCell)),
          ).toEqual(rows);
        },
      ),
    );
  });
});

const HEADER =
  "Binder Name,Binder Type,Name,Set code,Set name,Collector number,Foil,Quantity,Scryfall ID,Purchase price,Condition,Language,Proxy,Purchase price currency";
const ID = "0d3b0000-0000-4000-8000-0000000000aa";

describe("collection files", () => {
  it("reads a ManaBox export", () => {
    const file = readCollection(
      `${HEADER}\nBox,binder,"Boss, the Big",ABC,Alpha Set,12a,foil,3,${ID},0.25,near_mint,en,false,USD\nBox,binder,Ring,ABC,Alpha Set,1,normal,1,${ID},,near_mint,en,true,USD`,
    );
    expect(file.problems).toEqual([]);
    expect(file.rows).toMatchObject([
      {
        line: 2,
        quantity: 3,
        name: "Boss, the Big",
        set: "ABC",
        collectorNumber: "12a",
        finish: "foil",
        scryfallId: ID,
        purchasePrice: "0.25",
        purchaseCurrency: "USD",
        binder: "Box",
        proxy: false,
      },
      {
        line: 3,
        proxy: true,
        purchasePrice: undefined,
        purchaseCurrency: undefined,
      },
    ]);
  });
  it("keeps lists and decks apart from binders", () => {
    const file = readCollection(
      "Name,Quantity,Binder Type\nA,1,binder\nB,1,list\nC,1,deck",
    );
    expect(file.rows.map((row) => row.name)).toEqual(["A"]);
    expect(file.notInBinders.map((row) => row.name)).toEqual(["B", "C"]);
  });
  it("reads other column names, and counts one each without a quantity column", () => {
    expect(
      readCollection("Count;Card Name;Edition;Card Number\n2;Ring;abc;7").rows,
    ).toMatchObject([
      { quantity: 2, name: "Ring", set: "abc", collectorNumber: "7" },
    ]);
    expect(readCollection("name\nRing").rows).toMatchObject([
      { quantity: 1, name: "Ring" },
    ]);
  });
  it("reports bad rows with their line and keeps the good ones", () => {
    const file = readCollection(
      "Name,Quantity,Foil,Scryfall ID,Purchase price\nA,0,,,\nB,1.5,,,\nC,1,shiny,,\nD,1,,xyz,\nE,1,,,$3\nBoss, the Big,1,,,\nG,1,,,",
    );
    expect(file.problems.map((problem) => problem.line)).toEqual([
      2, 3, 4, 5, 6, 7,
    ]);
    expect(file.rows.map((row) => row.name)).toEqual(["G"]);
  });
  it("reads a plain list, including foils", () => {
    const file = readCollection(
      "2 Sol Ring (CMM) 396 *F*\n1 Boss, the Big\nnonsense",
    );
    expect(file).toMatchObject({
      kind: "text",
      rows: [
        {
          quantity: 2,
          name: "Sol Ring",
          set: "cmm",
          collectorNumber: "396",
          finish: "foil",
        },
        { name: "Boss, the Big", finish: "normal" },
      ],
      problems: [{ line: 3 }],
    });
  });
  it("asks for columns it does not know, then reads the ones chosen", () => {
    const text = "Kort,Antal,Folie\nBoss,2,foil\nRing,1,";
    expect(readCollection(text)).toMatchObject({
      kind: "csv",
      needsColumns: true,
      rows: [],
      problems: [],
      firstRows: [
        ["Kort", "Antal", "Folie"],
        ["Boss", "2", "foil"],
      ],
    });
    const at = { name: 0, quantity: 1, finish: 2 };
    expect(readCollection(text, { hasHeader: true, at })).toMatchObject({
      needsColumns: false,
      rows: [
        { line: 2, name: "Boss", quantity: 2, finish: "foil" },
        { line: 3, name: "Ring", quantity: 1, finish: "normal" },
      ],
    });
  });
  it("reads the first row as a card when there are no column names", () => {
    const text = "Boss;2\nRing;1";
    expect(readCollection(text).needsColumns).toBe(true);
    const file = readCollection(text, {
      hasHeader: false,
      at: { name: 0, quantity: 1 },
    });
    expect(file.header).toEqual(["Column 1", "Column 2"]);
    expect(file.rows.map((row) => row.name)).toEqual(["Boss", "Ring"]);
  });
  it("lets chosen columns replace the ones it found", () => {
    const text = "Name,English name\nAnneau,Ring";
    expect(readCollection(text).columns).toEqual({
      hasHeader: true,
      at: { name: 0 },
    });
    expect(
      readCollection(text, { hasHeader: true, at: { name: 1 } }).rows,
    ).toMatchObject([{ name: "Ring" }]);
  });
  it.each([
    "1 Boss, the Big\n1 Ring, the Small\nnonsense, here",
    "My list, updated\n1 Boss, the Big\n1 Ring",
    '"Unclosed, quote\n1 Ring',
  ])("still reads a plain list with commas: %j", (text) => {
    expect(readCollection(text).kind).toBe("text");
  });
});
