/**
 * A notebook is an ordinary .sql file: a comment line `-- %% Name` starts each cell, so SSMS and sqlcmd run the same
 * file unchanged. Splitting and joining give back exactly the same text.
 */
export interface Cell {
  /** The whole marker line with its line break, or empty for text above the first marker. */
  marker: string;
  title: string;
  body: string;
  /** The line break between this cell and the next. */
  separator: string;
}

const MARKER = /^--[ \t]*%%[^\r\n]*(\r\n|\n|$)/gm;
const titleOf = (marker: string) => marker.replace(/^--[ \t]*%%/, "").trim();

export function splitCells(sql: string): Cell[] {
  const markers = [...sql.matchAll(MARKER)];
  const starts = markers.map((m) => m.index);
  const cells: Cell[] = [];
  const add = (marker: string, from: number, to: number) => {
    const text = sql.slice(from, to);
    const separator = to < sql.length ? (/\r?\n$/.exec(text)?.[0] ?? "") : "";
    cells.push({ marker, title: titleOf(marker), body: text.slice(0, text.length - separator.length), separator });
  };
  if (markers.length === 0 || starts[0] > 0) add("", 0, starts[0] ?? sql.length);
  markers.forEach((m, i) => add(m[0], m.index + m[0].length, starts[i + 1] ?? sql.length));
  return cells;
}

export const joinCells = (cells: readonly Cell[]): string =>
  cells.map((c, i) => {
    const marker = c.marker && c.body && !/\n$/.test(c.marker) ? `${c.marker}\n` : c.marker;
    // A marker counts only at the start of a line
    const before = marker + c.body;
    const needsBreak = i < cells.length - 1 && !c.separator && before !== "" && !before.endsWith("\n");
    return before + (needsBreak ? "\n" : c.separator);
  }).join("");

export const setBody = (cells: readonly Cell[], index: number, body: string): Cell[] =>
  cells.map((c, i) => (i === index ? { ...c, body } : c));

export const setTitle = (cells: readonly Cell[], index: number, title: string): Cell[] => {
  const clean = title.replace(/[\r\n]+/g, " ").trim();
  return cells.map((c, i) => (i === index ? { ...c, title: clean, marker: `-- %% ${clean}\n` } : c));
};

export function insertCell(cells: readonly Cell[], after: number, title: string): Cell[] {
  const next = [...cells];
  const last = after >= cells.length - 1;
  if (next[after] && !next[after].separator) next[after] = { ...next[after], separator: "\n" };
  next.splice(after + 1, 0, { marker: `-- %% ${title}\n`, title, body: "", separator: last ? "" : "\n" });
  return next;
}

export const removeCell = (cells: readonly Cell[], index: number): Cell[] => {
  const next = cells.filter((_, i) => i !== index);
  return next.length ? next : splitCells("");
};
