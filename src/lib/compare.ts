/** Lines up the same query's rows from several servers. Pure, so it is tested without a browser. */
import type { ResultColumn, ResultSetPayload } from "../types";
import type { CellValue } from "./export";

export interface ComparedRow {
  key: CellValue[];
  /** One entry per server; null where the server has no such row. Values follow `valueColumns`. */
  servers: ((CellValue | undefined)[] | null)[];
  /** Differs from the first server: per server, per value column. A missing row marks every column. */
  differs: boolean[][];
  hasDifference: boolean;
}

export interface Comparison {
  keyColumns: ResultColumn[];
  valueColumns: ResultColumn[];
  rows: ComparedRow[];
  /** Values that differ, counting a missing row once. */
  differences: number;
  differentRows: number;
  /** Rows sharing their key with an earlier row of the same server; those are matched in order. */
  repeatedKeys: number;
  /** Columns of the first server that another one did not return. */
  missingColumns: string[][];
}

const NUMBER = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/** decimal(12,2) and decimal(12,4) print the same amount differently, so compare the amount, not its text. */
export function sameValue(a: CellValue | undefined, b: CellValue | undefined): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  const canonical = (v: CellValue) => {
    const m = NUMBER.exec(String(v));
    if (!m) return String(v);
    const digits = m[2].replace(/^0+(?=\d)/, "");
    const fraction = (m[3] ?? "").replace(/0+$/, "");
    const amount = fraction ? `${digits}.${fraction}` : digits;
    return m[1] === "-" && amount !== "0" ? `-${amount}` : amount;
  };
  // Text such as an NDC or a ZIP code keeps its leading zeros
  const text = (v: CellValue) => typeof v === "string" && /^[+-]?0\d/.test(v);
  return text(a) || text(b) ? String(a) === String(b) : canonical(a) === canonical(b);
}

/** "+9" or "-2.5" when both are numbers that fit a JavaScript number, otherwise nothing. */
export function delta(base: CellValue | undefined, value: CellValue | undefined): string {
  if (!NUMBER.test(String(base)) || !NUMBER.test(String(value))) return "";
  const digits = Math.max(...[base, value].map((v) => NUMBER.exec(String(v))![3]?.length ?? 0));
  const diff = Number(value) - Number(base);
  if (!Number.isFinite(diff) || Math.abs(Number(value)) > Number.MAX_SAFE_INTEGER || digits > 10) return "";
  const text = diff.toFixed(digits);
  return Number(text) === 0 ? "" : diff > 0 ? `+${text}` : text;
}

/** `sets[0]` is the server the others are compared with. Columns are matched by name, ignoring case. */
export function compareResults(sets: readonly ResultSetPayload[], keyNames: readonly string[]): Comparison {
  const base = sets[0];
  const lower = (s: string) => s.toLowerCase();
  const keys = new Set(keyNames.map(lower));
  const keyColumns = base.columns.filter((c) => keys.has(lower(c.name)));
  const valueColumns = base.columns.filter((c) => !keys.has(lower(c.name)));
  const indexIn = (set: ResultSetPayload, cols: ResultColumn[]) =>
    cols.map((c) => set.columns.findIndex((x) => lower(x.name) === lower(c.name)));

  const rows = new Map<string, ComparedRow>();
  let repeatedKeys = 0;
  const missingColumns = sets.map((set) =>
    base.columns.filter((c) => !set.columns.some((x) => lower(x.name) === lower(c.name))).map((c) => c.name)
  );

  sets.forEach((set, server) => {
    const keyAt = indexIn(set, keyColumns);
    const valueAt = indexIn(set, valueColumns);
    const seen = new Map<string, number>();
    for (const row of set.rows) {
      const key = keyAt.map((i) => (i < 0 ? null : row[i]));
      const id = JSON.stringify(key.map((v) => (v === null ? null : String(v))));
      const nth = seen.get(id) ?? 0;
      seen.set(id, nth + 1);
      if (nth > 0) repeatedKeys++;
      const slot = `${id}#${nth}`;
      let entry = rows.get(slot);
      if (!entry) {
        entry = { key, servers: sets.map(() => null), differs: [], hasDifference: false };
        rows.set(slot, entry);
      }
      entry.servers[server] = valueAt.map((i) => (i < 0 ? undefined : row[i]));
    }
  });

  let differences = 0;
  let differentRows = 0;
  for (const row of rows.values()) {
    const first = row.servers[0];
    row.differs = row.servers.map((values, server) => {
      if (server === 0) return valueColumns.map(() => false);
      if (!values || !first) {
        // Neither server has it: the row came from a third one
        const missing = !values !== !first;
        if (missing) differences++;
        row.hasDifference ||= missing;
        return valueColumns.map(() => missing);
      }
      return values.map((v, i) => {
        // A column the server did not return is reported once, not in every row
        const differs = v !== undefined && !sameValue(first[i], v);
        if (differs) differences++;
        row.hasDifference ||= differs;
        return differs;
      });
    });
    if (row.hasDifference) differentRows++;
  }
  return { keyColumns, valueColumns, rows: [...rows.values()], differences, differentRows, repeatedKeys, missingColumns };
}

/** The comparison as one table, for export. */
export function comparisonTable(c: Comparison, servers: readonly string[], rows: readonly ComparedRow[]): ResultSetPayload {
  return {
    batchIndex: 0,
    resultSetIndex: 0,
    truncated: false,
    totalRowsRead: rows.length,
    columns: [
      ...c.keyColumns,
      ...c.valueColumns.flatMap((v) => servers.map((s) => ({ ...v, name: `${v.name} (${s})` }))),
      ...(c.valueColumns.length === 0 ? servers.map((s) => ({ name: `In ${s}`, dataTypeName: "bit", isNullable: false })) : []),
      { name: "Different", dataTypeName: "bit", isNullable: false },
    ],
    rows: rows.map((r) => [
      ...r.key,
      ...c.valueColumns.flatMap((_, i) => r.servers.map((s) => s?.[i] ?? null)),
      ...(c.valueColumns.length === 0 ? r.servers.map((s) => s !== null) : []),
      r.hasDifference,
    ]),
  };
}
