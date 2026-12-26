import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Play, Plus, Trash2 } from "lucide-react";
import type { ColumnFormat } from "../lib/cellFormat";
import { firstSqlLine } from "../lib/layout";
import { insertCell, joinCells, removeCell, setBody, setTitle, splitCells, type Cell } from "../lib/notebook";
import type { ExecuteQueryResult, QueryTab, ShownTheme } from "../types";
import type { QueryEditorHandle } from "./QueryEditor";
import { ResultsPane } from "./ResultsPane";
import { SqlCellEditor } from "./SqlCellEditor";

export interface CellRun {
  /** Counts runs in this tab, like the numbers beside a notebook's cells. */
  order: number;
  sql: string;
  startedAt: number | null;
  result: ExecuteQueryResult | null;
  error: string | null;
}

/** True only when the query finished without an error, so "Run all" may go on. */
export type RunCell = (cellId: string, sql: string) => Promise<boolean>;

export interface NotebookHandle {
  runFocused: () => void;
  runAll: () => void;
  focusedSql: () => string;
  insertAtCursor: (text: string) => void;
}

interface NotebookViewProps {
  tab: QueryTab;
  /** This tab's cell ids, in order. Kept outside so results survive a change of layout. */
  ids: string[];
  runs: Record<string, CellRun>;
  theme: ShownTheme;
  fontSize: number;
  stackResults: boolean;
  inlineMessages: boolean;
  columnFormats: Record<string, ColumnFormat>;
  onColumnFormatChange: (key: string, format: ColumnFormat) => void;
  onChangeSql: (sql: string) => void;
  onRun: RunCell;
  onEstimatedPlan: (sql: string) => void;
}

let nextId = 1;
const RESULT_HEIGHT = 360;

/** Room for the pane's bars and its rows, up to a limit; longer results scroll inside. */
function resultHeight(run: CellRun): number {
  const rows = Math.max(0, ...(run.result?.resultSets.map((r) => r.rows.length) ?? []));
  return rows ? Math.min(RESULT_HEIGHT, 36 + 54 + 32 + Math.max(2, rows) * 28) : 170;
}

export const NotebookView = forwardRef<NotebookHandle, NotebookViewProps>(function NotebookView(p, ref) {
  const cells = useMemo(() => splitCells(p.tab.sql), [p.tab.sql]);
  const { ids } = p;
  // Text typed or opened elsewhere can hold another number of cells
  while (ids.length < cells.length) ids.push(`cell${nextId++}`);
  ids.length = cells.length;

  const editors = useRef(new Map<string, QueryEditorHandle>());
  const sections = useRef(new Map<string, HTMLElement>());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const focused = Math.max(0, ids.indexOf(focusedId ?? ""));

  const latest = useRef(p);
  latest.current = p;

  const change = (next: Cell[]) => p.onChangeSql(joinCells(next));

  const changeBody = (index: number, body: string) => {
    const sql = joinCells(setBody(cells, index, body));
    // A marker line typed inside a cell starts a new one right after it
    const added = splitCells(sql).length - cells.length;
    if (added > 0) ids.splice(index + 1, 0, ...Array.from({ length: added }, () => `cell${nextId++}`));
    p.onChangeSql(sql);
  };

  const add = (after: number) => {
    const names = new Set(cells.map((c) => c.title));
    let n = cells.length + 1;
    while (names.has(`Query ${n}`)) n++;
    const id = `cell${nextId++}`;
    ids.splice(after + 1, 0, id);
    change(insertCell(cells, after, `Query ${n}`));
    requestAnimationFrame(() => editors.current.get(id)?.focus());
  };

  const remove = (index: number) => {
    const cell = cells[index];
    if (cell.body.trim() && !window.confirm(`Delete "${nameOf(cell, index)}" from this file?`)) return;
    ids.splice(index, 1);
    change(removeCell(cells, index));
  };

  const run = (index: number) => {
    const id = ids[index];
    const sql = editors.current.get(id)?.getExecutionSql() ?? cells[index].body;
    return sql.trim() ? p.onRun(id, sql) : Promise.resolve(true);
  };

  const runAll = async () => {
    if (runningAll || p.tab.isRunning) return;
    setRunningAll(true);
    const tabId = p.tab.id;
    try {
      for (const [i, id] of [...ids].entries()) {
        // Moving to another tab stops the rest: they would run there unseen
        if (latest.current.tab.id !== tabId) break;
        const sql = cells[i].body;
        if (!firstSqlLine(sql)) continue;
        if (!(await latest.current.onRun(id, sql))) break;
        // The result arrives before the tab is drawn as idle, and a busy tab takes no query
        while (latest.current.tab.isRunning) await new Promise((r) => window.setTimeout(r, 10));
      }
    } finally {
      setRunningAll(false);
    }
  };

  useImperativeHandle(ref, () => ({
    runFocused: () => void run(focused),
    runAll: () => void runAll(),
    focusedSql: () => editors.current.get(ids[focused])?.getExecutionSql() ?? cells[focused].body,
    insertAtCursor: (text) => editors.current.get(ids[focused])?.insertAtCursor(text),
  }));

  const small = "h-6 px-2 inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-850 hover:bg-surface-750 text-[11px] text-ink-200 disabled:opacity-40";

  return (
    <div className="h-full flex min-w-0">
      <nav aria-label="Queries in this file" className="w-52 shrink-0 overflow-y-auto bg-surface-900 border-r border-border-subtle text-xs">
        <div className="px-3 py-2 flex items-center justify-between">
          <span className="font-semibold text-ink-300">In this file</span>
          <button type="button" className={small} disabled={p.tab.isRunning || runningAll} onClick={() => void runAll()}>
            <Play className="w-3 h-3" /> Run all
          </button>
        </div>
        <ol className="px-1.5 pb-2 space-y-0.5">
          {cells.map((cell, i) => (
            <li key={ids[i]}>
              <button
                type="button"
                aria-current={i === focused}
                onClick={() => {
                  sections.current.get(ids[i])?.scrollIntoView({ block: "start" });
                  editors.current.get(ids[i])?.focus();
                }}
                className={`w-full px-2 py-1.5 rounded text-left truncate ${i === focused ? "bg-sky-500/15 text-ink-50" : "text-ink-200 hover:bg-surface-850"}`}
              >
                {nameOf(cell, i)}
              </button>
            </li>
          ))}
        </ol>
        <p className="px-3 pb-3 text-[11px] text-ink-400">
          A line that starts with <code className="font-mono">-- %%</code> begins a query. Results are not saved in the file.
        </p>
      </nav>

      <div className="flex-1 min-w-0 overflow-y-auto p-3 space-y-3">
        {cells.map((cell, i) => {
          const id = ids[i];
          const cellRun = p.runs[id];
          const name = nameOf(cell, i);
          return (
            <section
              key={id}
              ref={(el) => {
                if (el) sections.current.set(id, el);
                else sections.current.delete(id);
              }}
              aria-label={name}
              className={`rounded border bg-surface-950 overflow-hidden ${i === focused ? "border-sky-500/60" : "border-border-subtle"}`}
            >
              <div className="min-h-9 px-2 flex items-center gap-2 bg-surface-900 border-b border-border-subtle">
                <button
                  type="button"
                  aria-label={`Run ${name}`}
                  title="Run this query or its selection (F5 or Ctrl+Enter)"
                  disabled={p.tab.isRunning || runningAll}
                  onClick={() => void run(i)}
                  className="h-6 w-6 inline-flex items-center justify-center rounded bg-sky-600 hover:bg-sky-500 text-white disabled:bg-surface-800 disabled:text-ink-500"
                >
                  <Play className="w-3 h-3 fill-current" />
                </button>
                <span className="w-7 text-center font-mono text-[11px] text-ink-400" title="Order in which the queries ran">
                  [{cellRun?.order ?? " "}]
                </span>
                <CellTitle title={cell.title} fallback={name} onRename={(title) => change(setTitle(cells, i, title))} />
                {cellRun && cellRun.startedAt === null && !cell.body.includes(cellRun.sql) && (
                  <span className="text-[11px] text-amber-300 whitespace-nowrap">Edited since it ran</span>
                )}
                <button type="button" className={small} onClick={() => add(i)} title="Add a query below this one">
                  <Plus className="w-3 h-3" /> Add below
                </button>
                <button type="button" className={small} aria-label={`Delete ${name}`} title="Delete this query" onClick={() => remove(i)}>
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <SqlCellEditor
                ref={(handle) => {
                  if (handle) editors.current.set(id, handle);
                  else editors.current.delete(id);
                }}
                label={name}
                value={cell.body}
                theme={p.theme}
                fontSize={p.fontSize}
                onChange={(sql) => changeBody(i, sql)}
                onRun={() => void run(i)}
                onEstimatedPlan={() => p.onEstimatedPlan(editors.current.get(id)?.getExecutionSql() ?? cell.body)}
                onFocus={() => setFocusedId(id)}
              />
              {cellRun && (
                <div style={{ height: resultHeight(cellRun) }}>
                  <ResultsPane
                    isRunning={cellRun.startedAt !== null}
                    runningStartedAt={cellRun.startedAt}
                    result={cellRun.result}
                    plan={null}
                    error={cellRun.error}
                    formatScope={`${p.tab.id}|${id}`}
                    stackResults={p.stackResults}
                    inlineMessages={p.inlineMessages}
                    columnFormats={p.columnFormats}
                    onColumnFormatChange={p.onColumnFormatChange}
                    onJumpToLine={(line) => editors.current.get(id)?.revealLine(line)}
                  />
                </div>
              )}
            </section>
          );
        })}
        {p.tab.lastPlan && (
          <section aria-label="Estimated plan" className="h-80 rounded border border-border-subtle overflow-hidden">
            <ResultsPane
              isRunning={false}
              runningStartedAt={null}
              result={null}
              plan={p.tab.lastPlan}
              error={null}
              formatScope={p.tab.id}
              stackResults={false}
              inlineMessages={false}
              columnFormats={p.columnFormats}
              onColumnFormatChange={p.onColumnFormatChange}
              onJumpToLine={() => {}}
            />
          </section>
        )}
        <button type="button" className={small} onClick={() => add(cells.length - 1)}>
          <ArrowDownToLine className="w-3 h-3" /> Add a query at the end
        </button>
      </div>
    </div>
  );
});

function nameOf(cell: Cell, index: number): string {
  return cell.title || firstSqlLine(cell.body).slice(0, 40) || `Query ${index + 1}`;
}

/** Written to the file when the field is left, so half a name never lands in it. */
function CellTitle({ title, fallback, onRename }: { title: string; fallback: string; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== title) onRename(draft);
    setDraft(null);
  };
  return (
    <input
      type="text"
      aria-label="Query name"
      value={draft ?? title}
      placeholder={fallback}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") setDraft(null);
      }}
      className="flex-1 min-w-0 h-6 px-1.5 rounded bg-transparent hover:bg-surface-850 focus:bg-surface-950 border border-transparent focus:border-sky-500 focus:outline-none text-xs font-semibold text-ink-100 placeholder:text-ink-400"
    />
  );
}
