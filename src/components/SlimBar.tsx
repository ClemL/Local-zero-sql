import { GitBranch, Play, Shield, ShieldAlert, Square } from "lucide-react";
import type { DatabaseNode, QueryTab, SavedConnectionSummary } from "../types";
import { ENV_STYLES } from "./ConnectionBar";
import { DisplayGear, MenuBar, type Menu } from "./MenuBar";

interface SlimBarProps {
  menus: Menu[];
  suspended: boolean;
  onOpenPalette: () => void;
  onOpenDisplaySettings: () => void;
  connections: SavedConnectionSummary[];
  activeConnection: SavedConnectionSummary | null;
  databases: DatabaseNode[];
  activeDatabase: string;
  onSelectConnection: (id: string) => void;
  onSelectDatabase: (name: string) => void;
  tabs: QueryTab[];
  activeTab: QueryTab;
  onSelectTab: (id: string) => void;
  onAddTab: () => void;
  /** Which of the two fills the window, or null when the layout shows both. */
  view: "query" | "results" | null;
  onViewChange: (view: "query" | "results") => void;
  effectiveReadOnly: boolean;
  onToggleReadOnly: () => void;
  onEstimatedPlan: () => void;
  onExecute: () => void;
  onCancel: () => void;
}

const NEW_TAB = "+new";
const SELECT =
  "h-7 min-w-0 px-1.5 rounded bg-surface-850 border border-border-strong text-xs text-ink-100 focus:outline-none focus:border-sky-500 truncate";

/** The only bar of the One bar, Command line and Docked layouts. What it leaves out is in the command palette. */
export function SlimBar(p: SlimBarProps) {
  const env = p.activeConnection ? ENV_STYLES[p.activeConnection.environment] : null;
  const ready = p.activeConnection !== null && !p.activeTab.isRunning;
  return (
    <header className="flex flex-col bg-surface-900 border-b border-border-subtle select-none shrink-0">
      <div className={`h-[2px] w-full ${env ? env.stripe : "bg-surface-800"}`} />
      <div className="min-h-10 px-1.5 flex items-center gap-1.5">
        <MenuBar compact menus={p.menus} suspended={p.suspended} onOpenPalette={p.onOpenPalette} />
        {env && (
          <span className={`hidden sm:inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${env.badge}`}>
            {env.label}
          </span>
        )}
        <select
          aria-label="Active SQL Connection"
          value={p.activeConnection?.id ?? ""}
          onChange={(e) => p.onSelectConnection(e.target.value)}
          className={`${SELECT} flex-1 max-w-52`}
        >
          <option value="" disabled>
            {p.connections.length === 0 ? "No saved connections" : "Select connection"}
          </option>
          {p.connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {p.activeConnection && (
          <select
            aria-label="Available Databases"
            value={p.activeDatabase}
            onChange={(e) => p.onSelectDatabase(e.target.value)}
            className={`${SELECT} flex-1 max-w-36`}
          >
            {!p.databases.some((d) => d.name === p.activeDatabase) && (
              <option value={p.activeDatabase}>{p.activeDatabase || "(default DB)"}</option>
            )}
            {p.databases.map((d) => (
              <option key={d.name}>{d.name}</option>
            ))}
          </select>
        )}
        <select
          aria-label="Query tab"
          title="Switch query tab (Ctrl+N opens one, Ctrl+W closes this one)"
          value={p.activeTab.id}
          onChange={(e) => (e.target.value === NEW_TAB ? p.onAddTab() : p.onSelectTab(e.target.value))}
          className={`${SELECT} flex-1 max-w-44`}
        >
          {p.tabs.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
              {t.sql !== t.savedSql ? " •" : ""}
            </option>
          ))}
          <option value={NEW_TAB}>New query</option>
        </select>

        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          {p.activeTab.openTransactionCount > 0 && (
            <span
              title="This pinned tab has uncommitted transactions. Run COMMIT or ROLLBACK."
              className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-500/20 text-red-300 border border-red-500/50"
            >
              OPEN TRAN ({p.activeTab.openTransactionCount})
            </span>
          )}
          {p.view && (
            <div role="group" aria-label="Show" title="Ctrl+R switches" className="flex rounded border border-border-strong overflow-hidden">
              {(["query", "results"] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  aria-pressed={p.view === view}
                  onClick={() => p.onViewChange(view)}
                  className={`h-7 px-2.5 text-xs ${p.view === view ? "bg-sky-600 text-white" : "bg-surface-850 text-ink-200 hover:bg-surface-750"}`}
                >
                  {view === "query" ? "Query" : "Results"}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={p.onToggleReadOnly}
            aria-label="Read-Only mode"
            aria-pressed={p.effectiveReadOnly}
            title={p.effectiveReadOnly ? "Read-Only is on: writes and DDL are blocked." : "Read-Only is off: writes and DDL are allowed."}
            className={`h-7 px-1.5 inline-flex items-center gap-1 rounded border text-xs ${
              p.effectiveReadOnly
                ? "bg-emerald-500/12 text-emerald-300 border-emerald-500/40"
                : "bg-amber-500/12 text-amber-300 border-amber-500/40"
            }`}
          >
            {p.effectiveReadOnly ? <Shield className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{p.effectiveReadOnly ? "Read-Only" : "Read/Write"}</span>
          </button>
          <button
            type="button"
            onClick={p.onEstimatedPlan}
            disabled={!ready}
            aria-label="Estimated plan"
            title="Estimated plan, without running the query (Ctrl+L)"
            className="hidden sm:inline-flex h-7 w-7 items-center justify-center rounded border border-border-strong bg-surface-850 hover:bg-surface-750 disabled:opacity-40"
          >
            <GitBranch className="w-3.5 h-3.5 text-sky-400" />
          </button>
          {p.activeTab.isRunning ? (
            <button
              type="button"
              onClick={p.onCancel}
              title="Cancel the running query (Shift+F5)"
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-medium"
            >
              <Square className="w-3 h-3 fill-current" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={p.onExecute}
              disabled={!ready}
              title="Execute the query or the selection (F5 or Ctrl+Enter)"
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:bg-surface-800 disabled:text-ink-500 text-white text-xs font-medium"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Execute
            </button>
          )}
          <DisplayGear onOpen={p.onOpenDisplaySettings} />
        </div>
      </div>
    </header>
  );
}
