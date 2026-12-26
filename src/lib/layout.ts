/**
 * How the window is arranged. Chosen in Tools > Options and kept between sessions; "classic" is the default and is
 * stored as no key at all. React reads it when the app starts, so public/boot.js does not.
 */
export const LAYOUTS = [
  { id: "classic", label: "Classic", tip: "Object Explorer on the left, the query above its results" },
  { id: "results", label: "Results first", tip: "The query folds to one line once it has run, with column statistics beside the rows" },
  { id: "notebook", label: "Notebook", tip: "Named queries in one .sql file, each with its own results" },
  { id: "side", label: "Side by side", tip: "The query on the left, its results on the right" },
  { id: "compare", label: "Compare servers", tip: "One query on several connections, always Read-Only, with the differences marked" },
  { id: "onebar", label: "One bar", tip: "One toolbar, and the query or its results over the whole window" },
  { id: "command", label: "Command line", tip: "The editor alone; the command palette also finds tables and past queries" },
  { id: "docked", label: "Docked", tip: "A narrow window beside another app, with every column of the selected row below the grid" },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]["id"];

export const LAYOUT_KEY = "localzerosql.layout";
export const DEFAULT_LAYOUT: LayoutId = "classic";

export function loadLayout(): LayoutId {
  try {
    const saved = window.localStorage.getItem(LAYOUT_KEY);
    return LAYOUTS.find((l) => l.id === saved)?.id ?? DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(layout: LayoutId): void {
  try {
    if (layout === DEFAULT_LAYOUT) window.localStorage.removeItem(LAYOUT_KEY);
    else window.localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // Storage blocked: the choice lasts until the window closes
  }
}

/** Drawn with one slim toolbar instead of the menu bar and the connection bar. */
export const isSlim = (layout: LayoutId): boolean => layout === "onebar" || layout === "command" || layout === "docked";

/** Below this width the connection bar's buttons no longer fit. */
export const NARROW_WINDOW = 960;

/** What is drawn: a layout made for a wide window shows as Docked while the window is narrow. */
export const shownLayout = (chosen: LayoutId, narrow: boolean): LayoutId =>
  narrow && !isSlim(chosen) ? "docked" : chosen;

/** The first line that is not blank or a comment, for the one-line view of a query. */
export function firstSqlLine(sql: string): string {
  const lines = sql.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.trim());
  return lines.find((l) => l && !l.startsWith("--")) ?? lines.find(Boolean) ?? "";
}
