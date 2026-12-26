import { expect, test } from "@playwright/test";
import { compareResults, comparisonTable, delta, sameValue } from "../../src/lib/compare";
import { insertCell, joinCells, removeCell, setBody, setTitle, splitCells } from "../../src/lib/notebook";
import type { ResultSetPayload } from "../../src/types";

test("notebook cells join back to exactly the same file", () => {
  for (const sql of [
    "",
    "SELECT 1;",
    "-- %% One\nSELECT 1;\n\n-- %% Two\nSELECT 2;\n",
    "SELECT 0;\r\n-- %% One\r\nSELECT 1;\r\n-- %%Two\r\n",
    "\n\n-- %% Only",
    "-- %% A\n-- %% B\n-- %% C",
    "SELECT '\n -- %% not a marker';\nGO\n",
  ]) {
    expect(joinCells(splitCells(sql)), JSON.stringify(sql)).toBe(sql);
  }
  expect(splitCells("SELECT 0;\n-- %% One \nSELECT 1;\n").map((c) => [c.title, c.body])).toEqual([["", "SELECT 0;"], ["One", "SELECT 1;\n"]]);
});

test("notebook edits keep every other cell as it was", () => {
  const cells = splitCells("-- %% One\nSELECT 1;\n-- %% Two");
  expect(joinCells(setBody(cells, 1, "SELECT 2;"))).toBe("-- %% One\nSELECT 1;\n-- %% Two\nSELECT 2;");
  expect(joinCells(setBody(cells, 0, "SELECT 1;\n"))).toBe("-- %% One\nSELECT 1;\n\n-- %% Two");
  expect(joinCells(setTitle(cells, 0, "New\nname"))).toBe("-- %% New name\nSELECT 1;\n-- %% Two");
  expect(joinCells(insertCell(cells, 0, "Mid"))).toBe("-- %% One\nSELECT 1;\n-- %% Mid\n\n-- %% Two");
  const added = insertCell(splitCells("SELECT 1;"), 0, "Query 2");
  expect(splitCells(joinCells(added)).map((c) => c.title)).toEqual(["", "Query 2"]);
  expect(joinCells(removeCell(cells, 0))).toBe("-- %% Two");
  expect(joinCells(removeCell(splitCells("x"), 0))).toBe("");
});

const set = (names: string[], rows: ResultSetPayload["rows"]): ResultSetPayload => ({
  batchIndex: 0, resultSetIndex: 0, truncated: false, totalRowsRead: rows.length, rows,
  columns: names.map((name) => ({ name, dataTypeName: "int", isNullable: true })),
});

test("amounts compare by value, identifiers by text", () => {
  expect(sameValue("10.50", "10.5000")).toBe(true);
  expect(sameValue(10, "10.0")).toBe(true);
  expect(sameValue("-0.00", 0)).toBe(true);
  expect(sameValue("02474", "2474")).toBe(false);
  expect(sameValue("00093714656", "93714656")).toBe(false);
  expect(sameValue(null, "")).toBe(false);
  expect(sameValue("12345678901234567890.1", "12345678901234567890.2")).toBe(false);
  expect([delta(362, 371), delta("10.5", "8.25"), delta("a", 1), delta(1, "1.0")]).toEqual(["+9", "-2.25", "", ""]);
});

test("rows match by key; changed values, missing and extra rows count", () => {
  const c = compareResults(
    [
      set(["Name", "Claims"], [["Bay", 362], ["Elm", 168], ["Harbor", 120]]),
      set(["name", "claims"], [["Harbor", 126], ["Bay", 362], ["New", 1]]),
      set(["Name"], [["Bay"], ["Elm"], ["Harbor"]]),
    ],
    ["Name"]
  );
  expect(c.rows.map((r) => [r.key[0], r.hasDifference])).toEqual([["Bay", false], ["Elm", true], ["Harbor", true], ["New", true]]);
  expect([c.differences, c.differentRows, c.repeatedKeys]).toEqual([3, 3, 0]);
  expect(c.missingColumns).toEqual([[], [], ["Claims"]]);
  expect(comparisonTable(c, ["Dev", "Stg", "Prod"], c.rows).rows[1]).toEqual(["Elm", 168, null, null, true]);
});

test("rows that share a key are matched in order and reported", () => {
  const c = compareResults([set(["K", "V"], [[1, 1], [1, 2]]), set(["K", "V"], [[1, 1], [1, 3]])], ["K"]);
  expect([c.repeatedKeys, c.differences]).toEqual([2, 1]);
});
