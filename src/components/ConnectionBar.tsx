import { useState } from "react";
import {
  Activity,
  Command,
  Database,
  Download,
  FolderOpen,
  GitBranch,
  History,
  KeyRound,
  Lock,
  MessageSquareText,
  Moon,
  PanelLeft,
  Pin,
  PinOff,
  Play,
  Plus,
  Rows3,
  Save,
  Settings2,
  Shield,
  ShieldAlert,
  Square,
  Sun,
} from "lucide-react";
import { isDarkTheme } from "../lib/display";
import type {
  DatabaseNode,
  EnvironmentKind,
  SavedConnectionSummary,
  ShownTheme,
} from "../types";

interface ConnectionBarProps {
  connections: SavedConnectionSummary[];
  activeConnection: SavedConnectionSummary | null;
  databases: DatabaseNode[];
  activeDatabase: string;
  loadingDatabases: boolean;
  effectiveReadOnly: boolean;
  usePinnedSession: boolean;
  openTransactionCount: number;
  includeStatistics: boolean;
  stackResults: boolean;
  inlineMessages: boolean;
  isRunning: boolean;
  isDirty: boolean;
  sidebarOpen: boolean;
  historyCount: number;
  historyOpen: boolean;
  theme: ShownTheme;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onSelectConnection: (id: string) => void;
  onSelectDatabase: (dbName: string) => void;
  onNewConnection: () => void;
  onEditConnection: (id: string) => void;
  onClearTokenCache: () => void;
  onOpenSqlFile: () => void;
  onSaveSqlFile: () => void;
  onOpenSnippets: () => void;
  onToggleHistory: () => void;
  onTogglePinnedSession: () => void;
  onToggleStatistics: () => void;
  onToggleStackResults: () => void;
  onToggleInlineMessages: () => void;
  onToggleReadOnly: () => void;
  onEstimatedPlan: () => void;
  onStreamExport: (format: "csv" | "json") => void;
  onExecute: () => void;
  onCancel: () => void;
  /** The layout has these buttons in its side rail. */
  hideFileGroup?: boolean;
  /** Comparing servers never writes, whatever the tab's own Read-Only setting is. */
  comparing?: boolean;
}

export const ENV_STYLES: Record<
  EnvironmentKind,
  { label: string; badge: string; dot: string; stripe: string }
> = {
  prod: {
    label: "PROD",
    badge: "bg-red-500/15 text-red-300 border-red-500/40",
    dot: "bg-red-500",
    stripe: "bg-red-500",
  },
  staging: {
    label: "STAGING",
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    dot: "bg-amber-400",
    stripe: "bg-amber-400",
  },
  dev: {
    label: "DEV",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    dot: "bg-emerald-400",
    stripe: "bg-emerald-500/60",
  },
};

export function ConnectionBar({
  connections,
  activeConnection,
  databases,
  activeDatabase,
  loadingDatabases,
  effectiveReadOnly,
  usePinnedSession,
  openTransactionCount,
  includeStatistics,
  stackResults,
  inlineMessages,
  isRunning,
  isDirty,
  sidebarOpen,
  historyCount,
  historyOpen,
  theme,
  onToggleTheme,
  onToggleSidebar,
  onSelectConnection,
  onSelectDatabase,
  onNewConnection,
  onEditConnection,
  onClearTokenCache,
  onOpenSqlFile,
  onSaveSqlFile,
  onOpenSnippets,
  onToggleHistory,
  onTogglePinnedSession,
  onToggleStatistics,
  onToggleStackResults,
  onToggleInlineMessages,
  onToggleReadOnly,
  onEstimatedPlan,
  onStreamExport,
  onExecute,
  onCancel,
  hideFileGroup = false,
  comparing = false,
}: ConnectionBarProps) {
  const [streamMenuOpen, setStreamMenuOpen] = useState(false);

  const envStyle = activeConnection
    ? ENV_STYLES[activeConnection.environment] ?? ENV_STYLES.dev
    : null;

  return (
    <header className="relative flex flex-col bg-surface-900 border-b border-border-subtle select-none shrink-0">
      {/* Top 2px environment safety stripe */}
      <div
        className={`h-[2px] w-full transition-colors ${
          envStyle ? envStyle.stripe : "bg-surface-800"
        }`}
      />

      <div className="lzs-bar h-11 px-2.5 flex items-center justify-between gap-2">
        {/* Left: Sidebar toggle, branding, connection & database selectors */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            title={sidebarOpen ? "Hide Object Explorer" : "Show Object Explorer"}
            hidden={hideFileGroup}
            className={`p-1.5 rounded hover:bg-surface-800 transition-colors ${
              sidebarOpen ? "text-ink-200" : "text-ink-400"
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="lzs-brand flex items-center gap-1.5 pr-2 border-r border-border-subtle">
            <Database className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-semibold text-[13px] tracking-tight text-ink-50 whitespace-nowrap">
              LocalZeroSQL
            </span>
            <span
              title="Zero-egress mode: queries and results travel strictly between this desktop app and your target SQL Server."
              className="hidden 2xl:inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-surface-800 text-ink-300 border border-border-subtle"
            >
              <Lock className="w-2.5 h-2.5 text-emerald-400" />
              LOCAL
            </span>
          </div>

          {/* Connection & Database selectors */}
          <div className="flex items-center gap-1 min-w-0">
            <select
              aria-label="Active SQL Connection"
              value={activeConnection?.id ?? ""}
              onChange={(e) => onSelectConnection(e.target.value)}
              className="h-7 max-w-[180px] bg-surface-850 hover:bg-surface-800 border border-border-strong rounded px-2 text-xs text-ink-100 focus:outline-none focus:border-sky-500 transition-colors truncate"
            >
              <option value="" disabled>
                {connections.length === 0
                  ? "No saved connections..."
                  : "Select connection..."}
              </option>
              {connections.map((conn) => (
                <option key={conn.id} value={conn.id}>
                  [{conn.environment.toUpperCase()}] {conn.name}
                </option>
              ))}
            </select>

            {activeConnection && (
              <select
                aria-label="Available Databases"
                title="Switch target database for this tab"
                value={activeDatabase}
                disabled={loadingDatabases}
                onChange={(e) => onSelectDatabase(e.target.value)}
                className="h-7 max-w-[145px] bg-surface-950 hover:bg-surface-850 border border-border-subtle rounded px-2 font-mono text-[11px] text-sky-300 focus:outline-none focus:border-sky-500 transition-colors truncate disabled:opacity-60"
              >
                {databases.length === 0 ? (
                  <option value={activeDatabase}>
                    {loadingDatabases
                      ? "Loading DBs..."
                      : activeDatabase || "(default DB)"}
                  </option>
                ) : (
                  databases.map((db) => (
                    <option key={db.name} value={db.name}>
                      {db.name}
                    </option>
                  ))
                )}
              </select>
            )}

            <button
              type="button"
              onClick={onNewConnection}
              title="Add New Connection"
              className="h-7 w-7 inline-flex items-center justify-center rounded bg-surface-850 hover:bg-surface-750 border border-border-strong text-ink-200 transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {activeConnection && (
              <button
                type="button"
                onClick={() => onEditConnection(activeConnection.id)}
                title="Edit Active Connection"
                className="h-7 w-7 inline-flex items-center justify-center rounded bg-surface-850 hover:bg-surface-750 border border-border-strong text-ink-300 hover:text-ink-100 transition-colors shrink-0"
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onClearTokenCache}
              aria-label="Clear Entra token cache"
              title="Clear Entra token cache: sign in again so changed groups and roles apply"
              className="h-7 w-7 inline-flex items-center justify-center rounded bg-surface-850 hover:bg-surface-750 border border-border-strong text-ink-300 hover:text-ink-100 transition-colors shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Script Files, Snippets & History */}
          <div className={`${hideFileGroup ? "hidden" : "hidden md:flex"} items-center gap-0.5 pl-1.5 border-l border-border-subtle`}>
            <button
              type="button"
              onClick={onOpenSqlFile}
              title="Open local .sql script (Ctrl+O)"
              className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-surface-800 text-ink-300 hover:text-ink-100 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onSaveSqlFile}
              title="Save .sql script to disk (Ctrl+S)"
              className={`h-7 w-7 inline-flex items-center justify-center rounded hover:bg-surface-800 transition-colors relative ${
                isDirty ? "text-sky-300" : "text-ink-300 hover:text-ink-100"
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              {isDirty && (
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 absolute top-1 right-1" />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenSnippets}
              title="DBA Diagnostic Snippets (Ctrl+K, Ctrl+X in the editor)"
              className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-surface-800 text-ink-300 hover:text-ink-100 transition-colors"
            >
              <Command className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleHistory}
              title="Session Query History (RAM only)"
              className={`h-7 px-1.5 inline-flex items-center gap-1 rounded text-[11px] transition-colors ${
                historyOpen
                  ? "bg-surface-750 text-ink-50"
                  : "hover:bg-surface-800 text-ink-300 hover:text-ink-100"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {historyCount > 0 && (
                <span className="font-mono text-[10px] text-ink-400">
                  {historyCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Right: Env Badge, Pinned Session, Open Tran Warning, Stats, Read-Only, Plan, Stream Export, Execute, Theme */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeConnection && envStyle && (
            <span
              title={`${activeConnection.dataSource} (${activeConnection.authMode})`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${envStyle.badge}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${envStyle.dot}`} />
              {envStyle.label}
            </span>
          )}

          {/* Open Transaction Warning Badge (visible whenever @@TRANCOUNT > 0) */}
          {openTransactionCount > 0 && (
            <span
              title={`This pinned tab currently has ${openTransactionCount} uncommitted transaction(s) (@@TRANCOUNT = ${openTransactionCount}). Run COMMIT or ROLLBACK, or unpin the session to roll back.`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-500/20 text-red-300 border border-red-500/50 animate-pulse"
            >
              OPEN TRAN ({openTransactionCount})
            </span>
          )}

          {/* Pinned Session toggle (#temp tables & explicit transactions across runs) */}
          <button
            type="button"
            onClick={onTogglePinnedSession}
            title={
              usePinnedSession
                ? "Pinned Session ON: keeps a dedicated SqlConnection open for this tab (#temp tables & BEGIN TRAN persist across runs). Click to close session."
                : "Pinned Session OFF: each run uses a clean pooled connection. Click to pin a dedicated session for #temp tables & transactions."
            }
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium border transition-colors ${
              usePinnedSession
                ? "bg-sky-500/15 text-sky-300 border-sky-500/40"
                : "bg-surface-850 text-ink-400 border-border-subtle hover:text-ink-200 hover:bg-surface-800"
            }`}
          >
            {usePinnedSession ? (
              <Pin className="w-3.5 h-3.5" />
            ) : (
              <PinOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">Pin</span>
          </button>

          <button
            type="button"
            onClick={onToggleStatistics}
            title="Toggle SET STATISTICS IO, TIME ON (emits logical reads & CPU timings in Messages tab)"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium border transition-colors ${
              includeStatistics
                ? "bg-sky-500/15 text-sky-300 border-sky-500/40"
                : "bg-surface-850 text-ink-400 border-border-subtle hover:text-ink-200 hover:bg-surface-800"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Stats</span>
          </button>

          {[
            {
              label: "Stack",
              name: "Stack results",
              on: stackResults,
              onToggle: onToggleStackResults,
              Icon: Rows3,
              title: "Stack results: show every result set in one view, one above the other, instead of a tab each",
            },
            {
              label: "Inline",
              name: "Inline messages",
              on: inlineMessages,
              onToggle: onToggleInlineMessages,
              Icon: MessageSquareText,
              title: "Inline messages: show messages with the results, in the order the server sent them",
            },
          ].map(({ label, name, on, onToggle, Icon, title }) => (
            <button
              key={name}
              type="button"
              onClick={onToggle}
              aria-label={name}
              aria-pressed={on}
              title={title}
              className={`h-7 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium border transition-colors ${
                on
                  ? "bg-sky-500/15 text-sky-300 border-sky-500/40"
                  : "bg-surface-850 text-ink-400 border-border-subtle hover:text-ink-200 hover:bg-surface-800"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">{label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={onToggleReadOnly}
            disabled={comparing}
            title={
              comparing ? "Comparing servers is always Read-Only." :
              effectiveReadOnly
                ? "Read-Only Guard ENABLED: blocks write & DDL keywords locally."
                : "Read-Only Guard OFF: write & DDL statements permitted (missing-WHERE confirmation still active)."
            }
            className={`h-7 px-2 inline-flex items-center gap-1.5 rounded text-xs font-medium border transition-colors ${
              effectiveReadOnly
                ? "bg-emerald-500/12 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/20"
                : "bg-amber-500/12 text-amber-300 border-amber-500/40 hover:bg-amber-500/20"
            }`}
          >
            {effectiveReadOnly ? (
              <Shield className="w-3.5 h-3.5" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">
              {effectiveReadOnly ? "Read-Only" : "Read/Write"}
            </span>
          </button>

          <button
            type="button"
            onClick={onEstimatedPlan}
            disabled={!activeConnection || isRunning}
            title="Show Estimated Execution Plan via SET SHOWPLAN_XML ON without executing (Ctrl+L)"
            className="h-7 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 disabled:opacity-40 border border-border-strong text-xs text-ink-200 transition-colors"
          >
            <GitBranch className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden xl:inline">Plan</span>
          </button>

          {/* Direct Sidecar Streaming Export menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setStreamMenuOpen((o) => !o)}
              disabled={!activeConnection || isRunning || comparing}
              title="Run query and stream rows directly from .NET sidecar to disk (O(1) RAM for 500k+ rows)"
              className="h-7 w-7 inline-flex items-center justify-center rounded bg-surface-850 hover:bg-surface-750 disabled:opacity-40 border border-border-strong text-ink-200 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
            </button>

            {streamMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setStreamMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1 w-52 rounded-md bg-surface-900 border border-border-strong shadow-xl py-1 z-40 text-xs">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-400 border-b border-border-subtle">
                    Stream Directly to Disk
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStreamMenuOpen(false);
                      onStreamExport("csv");
                    }}
                    className="w-full px-2.5 py-1.5 text-left hover:bg-surface-800 text-ink-100"
                  >
                    Stream Query to CSV...
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStreamMenuOpen(false);
                      onStreamExport("json");
                    }}
                    className="w-full px-2.5 py-1.5 text-left hover:bg-surface-800 text-ink-100"
                  >
                    Stream Query to JSON...
                  </button>
                </div>
              </>
            )}
          </div>

          {isRunning ? (
            <button
              type="button"
              onClick={onCancel}
              title="Cancel running query (Shift+F5)"
              className="h-7 px-3 inline-flex items-center gap-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-medium transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onExecute}
              disabled={!activeConnection}
              title="Execute query or selection (F5 / Ctrl+Enter)"
              className="h-7 px-3 inline-flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:bg-surface-800 disabled:text-ink-500 text-white text-xs font-medium transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Execute</span>
              <kbd className="ml-0.5">
                F5
              </kbd>
            </button>
          )}

          {/* Dark / Light Mode Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            title={
              isDarkTheme(theme)
                ? "Switch to Light Mode"
                : "Switch to Dark Mode"
            }
            className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-surface-800 border border-border-subtle text-ink-300 hover:text-ink-50 transition-colors"
          >
            {isDarkTheme(theme) ? (
              <Sun className="w-3.5 h-3.5 text-amber-300" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-sky-600" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
