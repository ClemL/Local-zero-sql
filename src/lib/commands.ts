/**
 * The command palette's pure half: what a command is, how a query picks commands, and the
 * one-line snippet shown for an item that matches. No React, DOM or storage, so it is unit-tested
 * on its own; the same file serves every app that has a palette, so keep it free of imports.
 */

/** An action the command palette can run. Disabled commands are listed but cannot be run. */
export type Command = {
  id: string;
  label: string;
  /** Section shown beside the label and matched by the filter: "View", "Export"… */
  group: string;
  /** An emoji or symbol shown before the label; decorative, so it is not matched. */
  icon?: string;
  /** Display text for the command's shortcut, shown as a <kbd>. */
  hotkey?: string;
  disabled?: boolean;
  run: () => void;
};

/** Item results are capped, so a broad query on a large list stays quick. */
export const MAX_ITEMS = 50;

/**
 * Commands matching every whitespace-separated term of the query, in group or label. Those whose
 * label starts with the query come first; otherwise the registration order is kept, which puts
 * the commonest actions near the top.
 */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  const terms = q.split(/\s+/);
  const hits = commands.filter((c) => {
    const hay = `${c.group} ${c.label}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
  const leading = hits.filter((c) => c.label.toLowerCase().startsWith(q));
  return [...leading, ...hits.filter((c) => !leading.includes(c))];
}

/** True when every whitespace-separated term of the query occurs in the text, ignoring case. */
export function matchesAll(text: string, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return false;
  const hay = text.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

const SNIPPET = 80;

/**
 * One line of an item for the palette's results: the first line holding the first search term,
 * or else the first non-empty line, without its heading, quote or list marker, cut to about 80
 * characters around the match with an ellipsis on each cut side.
 */
export function snippet(text: string, query: string, width = SNIPPET): string {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return "";
  const term = query.trim().toLowerCase().split(/\s+/)[0];
  const line = (term && lines.find((l) => l.toLowerCase().includes(term))) || lines[0];
  const clean = line.replace(/^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "") || line;
  if (clean.length <= width) return clean;
  const at = term ? clean.toLowerCase().indexOf(term) : -1;
  const start = at > 20 ? Math.min(at - 20, clean.length - width) : 0;
  const end = start + width;
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

/** Whether a key press is one of the palette's own shortcuts: Ctrl+K, Cmd+K or Ctrl+Shift+P. */
export function isPaletteKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  if (e.altKey) return false;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  return mod && (key === "k" || (e.shiftKey && key === "p"));
}
