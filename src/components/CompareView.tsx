import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FileSpreadsheet, Loader2, Play, ShieldCheck, Square } from "lucide-react";
import { compareResults, comparisonTable, delta } from "../lib/compare";
import { exportResultSetToDisk, type CellValue } from "../lib/export";
import { cancelQuery, executeQuery } from "../lib/ipc";
import type { ExecuteQueryResult, QueryHistoryEntry, SavedConnectionSummary } from "../types";
import { ENV_STYLES } from "./ConnectionBar";

export interface CompareHandle {
  run: () => void;
  cancel: () => void;
}

interface CompareViewProps {
  connections: SavedConnectionSummary[];
  activeConnectionId: string | null;
  commandTimeoutSeconds: number;
  getSql: () => string;
  onRunningChange: (running: boolean) => void;
  onHistory: (entry: QueryHistoryEntry) => void;
  onExit: () => void;
}

type ServerRun = { queryId: string } & (
  | { state: "running" }
  | { state: "done"; result: ExecuteQueryResult }
  | { state: "failed"; message: string }
);

/** Both sides must be complete to be compared, so this is lower than the grid's own limit. */
const MAX_ROWS = 20_000;
const ROW_HEIGHT = 28;
const KEY_WIDTH = 190;
const VALUE_WIDTH = 170;

const show = (v: CellValue | undefined) =>
  v === undefined ? "No column" : v === null ? "NULL" : String(v);

/** Runs the query on every ticked connection, always Read-Only, and marks what differs. */
export const CompareView = forwardRef<CompareHandle, CompareViewProps>(function CompareView(p, ref) {
  // Only the connection in use is ticked at first, so nothing reaches another server unasked
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const ticked = chosen ?? new Set([p.activeConnectionId]);
  const [runs, setRuns] = useState<Record<string, ServerRun>>({});
  const [baseId, setBaseId] = useState<string | null>(null);
  const [chosenKeys, setChosenKeys] = useState<string[] | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const scroll = useRef<HTMLDivElement | null>(null);

  const included = p.connections.filter((c) => ticked.has(c.id));
  const running = Object.values(runs).some((r) => r.state === "running");

  const run = async () => {
    if (running) return;
    const sql = p.getSql();
    if (included.length < 2) return setNote("Tick at least two connections to compare them.");
    if (!sql.trim()) return setNote("Write a query to compare first.");
    setNote(null);
    p.onRunningChange(true);
    const jobs = included.map((conn) => ({ conn, queryId: crypto.randomUUID() }));
    setRuns(Object.fromEntries(jobs.map(({ conn, queryId }) => [conn.id, { queryId, state: "running" as const }])));
    await Promise.all(
      jobs.map(async ({ conn, queryId }) => {
        let outcome: ServerRun;
        let status: QueryHistoryEntry["status"] = "ok";
        let result: ExecuteQueryResult | null = null;
        try {
          result = await executeQuery({
            queryId,
            connectionId: conn.id,
            sql,
            // Whatever the tab or the connection allows: one query on several servers never writes
            readOnly: true,
            confirmDangerousWrite: false,
            usePinnedSession: false,
            sessionId: null,
            databaseOverride: null,
            commandTimeoutSeconds: p.commandTimeoutSeconds,
            maxRowsPerResultSet: MAX_ROWS,
          });
          const error = result.messages.find((m) => m.severity === "error")?.text;
          status = result.blockedByReadOnlyGuard ? "blocked" : result.cancelled ? "cancelled" : error ? "error" : "ok";
          const message =
            status === "blocked"
              ? result.guardReason || "Blocked: comparing is Read-Only."
              : status === "cancelled"
                ? "Cancelled."
                : (error ?? (result.requiresDangerousWriteConfirmation ? "Blocked: comparing is Read-Only." : null) ??
                  (result.resultSets.length === 0 ? "The query returned no result set." : null));
          outcome = message ? { queryId, state: "failed", message } : { queryId, state: "done", result };
        } catch (err) {
          status = "error";
          outcome = { queryId, state: "failed", message: err instanceof Error ? err.message : String(err) };
        }
        setRuns((prev) => ({ ...prev, [conn.id]: outcome }));
        p.onHistory({
          id: queryId,
          timestamp: new Date().toLocaleTimeString(),
          connectionId: conn.id,
          connectionName: conn.name,
          environment: conn.environment,
          database: conn.initialCatalog,
          sql,
          elapsedMs: result?.elapsedMs ?? 0,
          rowCount: result?.resultSets.reduce((n, s) => n + s.rows.length, 0) ?? 0,
          status,
        });
      })
    );
    p.onRunningChange(false);
  };

  const cancel = () => {
    for (const r of Object.values(runs)) if (r.state === "running") void cancelQuery(r.queryId).catch(() => {});
  };
  useImperativeHandle(ref, () => ({ run: () => void run(), cancel }));

  // Leaving the layout leaves nothing running that could no longer be seen or cancelled
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => () => cancelRef.current(), []);

  // A server unticked after the run leaves the comparison
  const done = included.flatMap((conn) => {
    const r = runs[conn.id];
    return r?.state === "done" ? [{ conn, result: r.result }] : [];
  });
  const base = done.find((d) => d.conn.id === baseId) ?? done.find((d) => d.conn.id === p.activeConnectionId) ?? done[0];
  const servers = base ? [base, ...done.filter((d) => d !== base)] : [];
  const baseSet = base?.result.resultSets[0];

  /** The first column that tells every row apart, or the first one. */
  const keys = useMemo(() => {
    if (!baseSet) return [];
    // Kept from run to run while the query still returns those columns
    if (chosenKeys?.every((k) => baseSet.columns.some((c) => c.name === k))) return chosenKeys;
    const unique = baseSet.columns.findIndex((_, i) => new Set(baseSet.rows.map((r) => String(r[i]))).size === baseSet.rows.length);
    const name = baseSet.columns[Math.max(0, unique)]?.name;
    return name === undefined ? [] : [name];
  }, [baseSet, chosenKeys]);

  const resultKey = servers.map((s) => s.result.queryId).join();
  const comparison = useMemo(
    () => (servers.length > 1 && !running ? compareResults(servers.map((s) => s.result.resultSets[0]), keys) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- servers is rebuilt every render; its results are not
    [resultKey, running, keys]
  );
  const rows = useMemo(
    () => (comparison ? (onlyDifferences ? comparison.rows.filter((r) => r.hasDifference) : comparison.rows) : []),
    [comparison, onlyDifferences]
  );
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => ROW_HEIGHT, overscan: 12 });

  const warnings = comparison
    ? [
        servers.some((s) => s.result.resultSets[0].truncated) &&
          `A server returned more than ${MAX_ROWS.toLocaleString()} rows, so rows past that count as missing. Narrow the query.`,
        comparison.repeatedKeys > 0 &&
          `${comparison.repeatedKeys.toLocaleString()} rows repeat a key and are matched in the order they came. Add a column to "Match rows by".`,
        ...comparison.missingColumns.map((names, i) => names.length > 0 && `${servers[i].conn.name} did not return ${names.join(", ")}.`),
        servers.some((s) => s.result.resultSets.length > 1) && "Only the first result set is compared.",
      ].filter(Boolean)
    : [];

  const exportCsv = async () => {
    if (!comparison) return;
    try {
      const saved = await exportResultSetToDisk(comparisonTable(comparison, servers.map((s) => s.conn.name), rows), "csv", "comparison");
      if (saved.saved) setNote(`Exported ${rows.length.toLocaleString()} rows to ${saved.path}`);
    } catch (err) {
      setNote(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const valueColumns = comparison?.valueColumns ?? [];
  // With no other column, one per server still shows which rows are missing
  const groups = valueColumns.length ? valueColumns.map((c, i) => ({ name: c.name, i })) : [{ name: "Row", i: -1 }];
  const width = (comparison?.keyColumns.length ?? 0) * KEY_WIDTH + groups.length * servers.length * VALUE_WIDTH;
  const button = "h-7 px-2.5 inline-flex items-center gap-1.5 rounded border border-border-strong bg-surface-850 hover:bg-surface-750 text-ink-100 disabled:opacity-40";

  return (
    <section aria-label="Compare servers" className="h-full flex flex-col bg-surface-950 text-xs text-ink-100">
      <div className="p-2 flex flex-wrap items-stretch gap-2 bg-surface-900 border-b border-border-subtle max-h-[45%] overflow-y-auto shrink-0">
        {p.connections.map((conn) => {
          const r = runs[conn.id];
          const env = ENV_STYLES[conn.environment];
          return (
            <label key={conn.id} className="w-60 p-2 flex gap-2 rounded border border-border-subtle bg-surface-950 cursor-pointer">
              <input
                type="checkbox"
                aria-label={`Include ${conn.name}`}
                checked={ticked.has(conn.id)}
                disabled={running}
                onChange={(e) => {
                  const next = new Set(p.connections.map((c) => c.id).filter((id) => ticked.has(id)));
                  if (e.target.checked) next.add(conn.id);
                  else next.delete(conn.id);
                  setChosen(next);
                }}
                className="mt-0.5 self-start accent-sky-500"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-semibold">{conn.name}</span>
                  <span className={`px-1 rounded border text-[9.5px] font-semibold ${env.badge}`}>{env.label}</span>
                </span>
                <span className="block truncate font-mono text-[10.5px] text-ink-400">
                  {conn.dataSource}
                  {conn.initialCatalog && ` / ${conn.initialCatalog}`}
                </span>
                <span className={`block break-words ${r?.state === "failed" ? "text-red-300" : "text-ink-300"}`}>
                  {r?.state === "running" ? (
                    <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Running…</span>
                  ) : r?.state === "failed" ? (
                    r.message
                  ) : r ? (
                    `${r.result.resultSets[0].rows.length.toLocaleString()} rows, ${r.result.elapsedMs.toLocaleString()} ms`
                  ) : (
                    "Not run"
                  )}
                </span>
              </span>
            </label>
          );
        })}
        <div className="ml-auto flex flex-col items-end justify-between gap-1.5">
          <div className="flex gap-1.5">
            {running ? (
              <button type="button" onClick={cancel} className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded bg-red-600 hover:bg-red-500 text-white">
                <Square className="w-3 h-3 fill-current" /> Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void run()}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                <Play className="w-3 h-3 fill-current" />
                Run on {included.length} {included.length === 1 ? "server" : "servers"}
              </button>
            )}
            <button type="button" className={button} onClick={p.onExit}>Exit compare</button>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" /> Writes are blocked while comparing
          </span>
        </div>
      </div>

      {(note || warnings.length > 0) && (
        <div role="status" className="px-3 py-1.5 space-y-0.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-200 text-[11px] shrink-0">
          {note && <p>{note}</p>}
          {warnings.map((w, i) => <p key={i}>{w}</p>)}
        </div>
      )}

      {comparison && baseSet ? (
        <>
          <div className="px-2 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 bg-surface-900 border-b border-border-subtle shrink-0">
            <fieldset className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <legend className="float-left mr-2 text-ink-300">Match rows by</legend>
              {baseSet.columns.map((c, i) => (
                <label key={i} className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    className="accent-sky-500"
                    checked={keys.includes(c.name)}
                    disabled={keys.length === 1 && keys[0] === c.name}
                    onChange={() => setChosenKeys(keys.includes(c.name) ? keys.filter((k) => k !== c.name) : [...keys, c.name])}
                  />
                  {c.name || "(no column name)"}
                </label>
              ))}
            </fieldset>
            <label className="inline-flex items-center gap-1.5 text-ink-300">
              Compare with
              <select
                value={base.conn.id}
                onChange={(e) => setBaseId(e.target.value)}
                className="h-7 px-1.5 rounded bg-surface-950 border border-border-strong text-ink-100"
              >
                {done.map((d) => <option key={d.conn.id} value={d.conn.id}>{d.conn.name}</option>)}
              </select>
            </label>
            <span className="ml-auto text-ink-200" data-testid="compare-summary">
              {comparison.differences === 0
                ? "No differences"
                : `${comparison.differences.toLocaleString()} ${comparison.differences === 1 ? "difference" : "differences"} in ${comparison.differentRows.toLocaleString()} of ${comparison.rows.length.toLocaleString()} rows`}
            </span>
            <div role="group" aria-label="Rows to show" className="flex rounded border border-border-strong overflow-hidden">
              {[true, false].map((only) => (
                <button
                  key={String(only)}
                  type="button"
                  aria-pressed={onlyDifferences === only}
                  onClick={() => setOnlyDifferences(only)}
                  className={`h-7 px-2.5 ${onlyDifferences === only ? "bg-sky-600 text-white" : "bg-surface-850 text-ink-200 hover:bg-surface-750"}`}
                >
                  {only ? "Only differences" : "All rows"}
                </button>
              ))}
            </div>
            <button type="button" className={button} onClick={() => void exportCsv()}>
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> CSV
            </button>
          </div>

          <div ref={scroll} role="region" aria-label="Comparison" tabIndex={0} className="flex-1 min-h-0 overflow-auto">
            <div style={{ width, minWidth: "100%" }}>
              <div className="sticky top-0 z-10 flex bg-surface-900 border-b border-border-strong">
                {comparison.keyColumns.map((c, i) => (
                  <div key={i} style={{ width: KEY_WIDTH }} className="shrink-0 px-2.5 py-1.5 border-r border-border-subtle self-end font-semibold truncate">{c.name}</div>
                ))}
                {groups.map((g) => (
                  <div key={g.i} style={{ width: VALUE_WIDTH * servers.length }} className="shrink-0 border-r border-border-strong">
                    <div className="px-2.5 pt-1.5 font-semibold truncate">{g.name}</div>
                    <div className="flex text-[10.5px] text-ink-400">
                      {servers.map((s) => (
                        <div key={s.conn.id} style={{ width: VALUE_WIDTH }} className="px-2.5 pb-1 truncate">{s.conn.name}</div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {rows.length === 0 && <p className="py-10 text-center text-ink-400">{onlyDifferences ? "Every row is the same on these servers." : "No server returned a row."}</p>}
              <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
                {virtual.getVirtualItems().map((v) => {
                  const row = rows[v.index];
                  return (
                    <div key={v.key} data-row style={{ position: "absolute", height: ROW_HEIGHT, transform: `translateY(${v.start}px)`, lineHeight: `${ROW_HEIGHT}px` }} className="flex w-full font-mono border-b border-border-subtle/60">
                      {row.key.map((value, i) => (
                        <div key={i} style={{ width: KEY_WIDTH }} title={show(value)} className="shrink-0 px-2.5 truncate border-r border-border-subtle">{show(value)}</div>
                      ))}
                      {groups.map((g) =>
                        servers.map((s, server) => {
                          const values = row.servers[server];
                          const value = values?.[g.i];
                          const differs = row.differs[server]?.[g.i] ?? (g.i < 0 && !values !== !row.servers[0]);
                          const change = differs && values ? delta(row.servers[0]?.[g.i], value) : "";
                          const text = values ? (g.i < 0 ? "Present" : show(value)) : "No row";
                          return (
                            <div
                              key={`${g.i}-${s.conn.id}`}
                              style={{ width: VALUE_WIDTH }}
                              title={text}
                              data-differs={differs || undefined}
                              className={`shrink-0 px-2.5 truncate border-r border-border-subtle/60 ${differs ? "bg-amber-500/15 text-amber-200 font-semibold" : values ? "" : "text-ink-400"}`}
                            >
                              {text}
                              {change && <span className="ml-2 font-normal">{change}</span>}
                            </div>
                          );
                        })
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : (
        <p className="flex-1 flex items-center justify-center px-6 text-center text-ink-400">
          {running ? "Running on each server…" : "Tick the connections to compare, then run the query above. Each one uses its own default database."}
        </p>
      )}
    </section>
  );
});
