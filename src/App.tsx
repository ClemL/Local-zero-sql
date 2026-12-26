import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AlertTriangle, PanelBottomOpen } from "lucide-react";
import { CommandPalette } from "./components/CommandPalette";
import { CompareView, type CompareHandle } from "./components/CompareView";
import { ConnectionBar } from "./components/ConnectionBar";
import { ConnectionModal } from "./components/ConnectionModal";
import { FinderPalette, type Finding } from "./components/FinderPalette";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { NotebookView, type CellRun, type NotebookHandle } from "./components/NotebookView";
import { QueryEditor, TabStrip, type QueryEditorHandle } from "./components/QueryEditor";
import { QuerySummary } from "./components/QuerySummary";
import { ResultsPane } from "./components/ResultsPane";
import { Sidebar, type SidebarHandle } from "./components/Sidebar";
import { RAIL_ICONS, SideRail } from "./components/SideRail";
import { SlimBar } from "./components/SlimBar";
import { DBA_SNIPPETS, SnippetPalette } from "./components/SnippetPalette";
import {
  openSqlScriptFromDisk,
  pickStreamingExportPath,
  saveSqlScriptToDisk,
} from "./lib/export";
import {
  cancelQuery,
  clearTokenCache,
  disconnectAll,
  closeSession,
  deleteConnection,
  executeQuery,
  exportQueryToFile,
  fetchDatabases,
  fetchEstimatedPlan,
  getSidecarHealth,
  isTauriRuntime,
  listConnections,
} from "./lib/ipc";
import { forgetSchema, loadRemembered } from "./lib/schemaCache";
import { ChangeConnectionDialog } from "./components/ChangeConnectionDialog";
import { DisplaySettingsDialog } from "./components/DisplaySettingsDialog";
import { MenuBar, type Menu } from "./components/MenuBar";
import { OptionsDialog } from "./components/OptionsDialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import {
  BUTTON_SIZES,
  DENSITIES,
  HEADERS,
  TEXT_SIZES,
  THEMES,
  applyDisplay,
  isDarkTheme,
  loadDisplay,
  onSchemeChange,
  saveDisplay,
  type Display,
  type ShownTheme,
  type ThemeId,
} from "./lib/display";
import type { Command } from "./lib/commands";
import { STANDARD, allKeysLabel, listenForHotkeys, type Binding, type ShortcutItem } from "./lib/hotkeys";
import {
  DEFAULT_LAYOUT,
  LAYOUTS,
  NARROW_WINDOW,
  firstSqlLine,
  isSlim,
  loadLayout,
  saveLayout,
  shownLayout,
  type LayoutId,
} from "./lib/layout";
import { hasTextSelection } from "./lib/textSelection";
import type { ColumnFormat } from "./lib/cellFormat";
import type {
  DatabaseNode,
  ExecuteQueryResult,
  QueryHistoryEntry,
  QueryTab,
  SavedConnectionSummary,
  SidecarHealth,
} from "./types";

const MAX_HISTORY_ENTRIES = 200;
const FONT_SIZE_STORAGE_KEY = "localzerosql.editorFontSize";

const KEYS: readonly Binding<"palette" | "help">[] = [
  { action: "palette", ...STANDARD.palette },
  { action: "help", ...STANDARD.help },
];

const SHORTCUT_ITEMS: readonly ShortcutItem[] = [
  { group: "Everywhere", label: "File menu (O Open, S Save, A Save As)", hotkey: "Alt+F" },
  { group: "Everywhere", label: "Query menu (D Disconnect, C Connection, X Execute, E Cancel, P Plan)", hotkey: "Alt+Q" },
  { group: "Everywhere", label: "Tools menu (C Clear Token Cache, O Options)", hotkey: "Alt+T" },
  { group: "Query", label: "Execute query or selection", hotkey: "F5 or Ctrl+Enter" },
  { group: "Query", label: "Cancel executing query", hotkey: "Shift+F5 or Ctrl+C" },
  { group: "Query", label: "Display estimated execution plan", hotkey: "Ctrl+L" },
  { group: "Query", label: "DBA diagnostic snippets, in the editor", hotkey: "Ctrl+K, Ctrl+X" },
  { group: "Files & tabs", label: "Open local .sql script", hotkey: "Ctrl+O" },
  { group: "Files & tabs", label: "Save .sql script", hotkey: "Ctrl+S" },
  { group: "Files & tabs", label: "New query tab", hotkey: "Ctrl+N" },
  { group: "Files & tabs", label: "Close query tab", hotkey: "Ctrl+W" },
  { group: "Results & editor", label: "Toggle results pane", hotkey: "Ctrl+R" },
  { group: "Results & editor", label: "Copy selected cells or rows (CSV)", hotkey: "Ctrl+C" },
  { group: "Results & editor", label: "Copy selected cells or rows with headers", hotkey: "Ctrl+Shift+C" },
  { group: "Results & editor", label: "Comment selected lines", hotkey: "Ctrl+K, Ctrl+C" },
  { group: "Results & editor", label: "Uncomment selected lines", hotkey: "Ctrl+K, Ctrl+U" },
  { group: "Results & editor", label: "Zoom editor font in / out / reset", hotkey: "Ctrl++ / Ctrl+- / Ctrl+0" },
];

const INITIAL_SQL = `-- LocalZeroSQL (Zero-Egress T-SQL Client)
-- F5 / Ctrl+Enter: Execute   | Shift+F5: Cancel    | Ctrl+L: Estimated Plan
-- Ctrl+R: Toggle Results     | Ctrl+O / S: Files   | Ctrl+Shift+P: Commands
SELECT
    @@SERVERNAME AS ServerName,
    DB_NAME() AS CurrentDatabase,
    SUSER_SNAME() AS AuthenticatedPrincipal,
    SYSUTCDATETIME() AS UtcNow;
`;

const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 22;

function loadInitialFontSize(): number {
  try {
    const raw = Number(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_FONT_SIZE && raw <= MAX_FONT_SIZE) return raw;
  } catch {
    // Ignore
  }
  return 13;
}

/** An on/off preference kept between sessions, off until the user turns it on. */
function useStoredToggle(key: string): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(key) === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, String(on));
    } catch {
      // Ignore storage access restrictions
    }
  }, [key, on]);
  return [on, () => setOn((v) => !v)];
}

const NARROW_QUERY = `(max-width: ${NARROW_WINDOW - 1}px)`;

function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

const failed = (res: ExecuteQueryResult) =>
  !!res.blockedByReadOnlyGuard || res.cancelled || res.messages.some((m) => m.severity === "error");

/** A tab's own Max Rows, or the default for its connection. */
function maxRowsFor(tab: QueryTab, conn: SavedConnectionSummary | null | undefined): number {
  return tab.maxRowsPerResultSet ?? (conn?.distant ? 1_000 : 100_000);
}

function createTab(
  title: string,
  connectionId: string | null,
  sql = "",
  opts?: { databaseOverride?: string | null; filePath?: string | null }
): QueryTab {
  return {
    id: crypto.randomUUID(),
    title,
    sql,
    savedSql: sql,
    filePath: opts?.filePath ?? null,
    connectionId,
    databaseOverride: opts?.databaseOverride ?? null,
    readOnlyOverride: null,
    usePinnedSession: false,
    openTransactionCount: 0,
    includeStatistics: false,
    commandTimeoutSeconds: 0,
    maxRowsPerResultSet: null,
    isRunning: false,
    runningStartedAt: null,
    activeQueryId: null,
    lastResult: null,
    lastRunSql: null,
    lastPlan: null,
    lastError: null,
  };
}

interface PendingDangerousExecution {
  tabId: string;
  connectionId: string;
  sql: string;
  warning: string;
  /** The notebook cell it came from. */
  cellId?: string;
}

export function App() {
  const [display, setDisplay] = useState<Display>(loadDisplay);
  const [resolvedTheme, setResolvedTheme] = useState<ShownTheme>(() => applyDisplay(display));
  const [editorFontSize, setEditorFontSize] = useState<number>(loadInitialFontSize);
  const [stackResults, toggleStackResults] = useStoredToggle("localzerosql.stackResults");
  const [inlineMessages, toggleInlineMessages] = useStoredToggle("localzerosql.inlineMessages");

  const [chosenLayout, setChosenLayout] = useState<LayoutId>(loadLayout);
  const layout = shownLayout(chosenLayout, useNarrowWindow());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const beforeCompareRef = useRef<LayoutId>(chosenLayout === "compare" ? DEFAULT_LAYOUT : chosenLayout);
  const changeLayout = useCallback((next: LayoutId) => {
    if (next !== "compare") beforeCompareRef.current = next;
    setChosenLayout(next);
    saveLayout(next);
  }, []);

  const [connections, setConnections] = useState<SavedConnectionSummary[]>([]);
  const [tabs, setTabs] = useState<QueryTab[]>(() => [
    createTab("Query 1", null, INITIAL_SQL),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const tabCounterRef = useRef(2);

  const [databasesByConn, setDatabasesByConn] = useState<
    Record<string, DatabaseNode[]>
  >({});
  const [loadingDatabasesFor, setLoadingDatabasesFor] = useState<string | null>(
    null
  );

  // The other layouts start with Object Explorer closed; its button and the palette still open it
  const [sidebarOpen, setSidebarOpen] = useState(layout === "classic");
  const [sidebarWidth, setSidebarWidth] = useState(276);
  // One bar and Command line start on the query alone
  const [resultsOpen, setResultsOpen] = useState(layout !== "onebar" && layout !== "command");
  /** Results first: the tab whose query is folded to one line. */
  const [foldedTabId, setFoldedTabId] = useState<string | null>(null);
  const [cellRuns, setCellRuns] = useState<Record<string, Record<string, CellRun>>>({});
  const cellIdsRef = useRef<Record<string, string[]>>({});
  const cellOrderRef = useRef(1);
  const [comparing, setComparing] = useState(false);
  // Kept here so a column's format survives re-running the query and hiding the results pane
  const [columnFormats, setColumnFormats] = useState<Record<string, ColumnFormat>>({});
  const [editorHeightPct, setEditorHeightPct] = useState(layout === "docked" ? 36 : 54);
  const [editorWidthPct, setEditorWidthPct] = useState(46);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingConnId, setEditingConnId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [changeConnectionOpen, setChangeConnectionOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [history, setHistory] = useState<QueryHistoryEntry[]>([]);
  const [pendingDanger, setPendingDanger] =
    useState<PendingDangerousExecution | null>(null);

  const [sidecarHealth, setSidecarHealth] = useState<SidecarHealth | null>(null);
  const [hostNotice, setHostNotice] = useState<string | null>(null);

  const editorRef = useRef<QueryEditorHandle | null>(null);
  const lastRunSqlRef = useRef<string | null>(null);
  const mainSplitRef = useRef<HTMLDivElement | null>(null);
  const sidebarRef = useRef<SidebarHandle | null>(null);
  const notebookRef = useRef<NotebookHandle | null>(null);
  const compareRef = useRef<CompareHandle | null>(null);

  const drawnLayoutRef = useRef(layout);
  useEffect(() => {
    if (drawnLayoutRef.current === layout) return;
    drawnLayoutRef.current = layout;
    setSidebarOpen(layout === "classic");
    setResultsOpen(layout !== "onebar" && layout !== "command");
    setFoldedTabId(null);
    // Docked needs the height for the grid and the selected row
    setEditorHeightPct(layout === "docked" ? 36 : 54);
  }, [layout]);

  const handleDisplayChange = useCallback((next: Display) => {
    setDisplay(next);
    saveDisplay(next);
    setResolvedTheme(applyDisplay(next));
  }, []);

  // Keep DOM attributes and Monaco synced with display settings and OS prefers-color-scheme changes
  useEffect(() => {
    setResolvedTheme(applyDisplay(display));
    if (display.theme !== "system") return;
    return onSchemeChange(() => {
      setResolvedTheme(applyDisplay(display));
    });
  }, [display]);

  // Shared command palette and Keyboard shortcuts keys (respects text inputs, Monaco, and dialogs)
  useEffect(() => {
    return listenForHotkeys(
      () => KEYS,
      (action) => {
        if (action === "palette") setPaletteOpen(true);
        else setShortcutsOpen(true);
      }
    );
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(editorFontSize));
    } catch {
      // Ignore
    }
  }, [editorFontSize]);

  const connectionsById = useMemo(() => {
    const map: Record<string, SavedConnectionSummary> = {};
    for (const c of connections) {
      map[c.id] = c;
    }
    return map;
  }, [connections]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const activeConnection = activeTab.connectionId
    ? connectionsById[activeTab.connectionId] ?? null
    : null;

  const activeDatabase =
    activeTab.databaseOverride ?? activeConnection?.initialCatalog ?? "";

  const effectiveReadOnly =
    activeTab.readOnlyOverride ?? activeConnection?.readOnly ?? false;

  const isDirty = activeTab.sql !== activeTab.savedSql;

  const activeErrorMessages = useMemo(
    () =>
      (activeTab.lastResult?.messages ?? []).filter(
        (m) => m.severity === "error"
      ),
    [activeTab.lastResult]
  );

  const refreshConnections = useCallback(async () => {
    if (!isTauriRuntime()) {
      setHostNotice(
        "Running in browser preview mode — launch via `npm run tauri dev` for Windows Credential Manager & local .NET 10 SQL execution."
      );
      return;
    }

    try {
      const [conns, health] = await Promise.all([
        listConnections(),
        getSidecarHealth().catch(() => null),
      ]);
      setConnections(conns);
      if (health) {
        setSidecarHealth(health);
      }
      if (conns.length > 0) {
        setTabs((prev) =>
          prev.map((t) =>
            t.connectionId ? t : { ...t, connectionId: conns[0].id }
          )
        );
      }
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshConnections();
  }, [refreshConnections]);

  // Lazily fetch available databases for the active connection
  useEffect(() => {
    if (!activeConnection || !isTauriRuntime()) return;
    if (databasesByConn[activeConnection.id]) return;

    const connId = activeConnection.id;
    setLoadingDatabasesFor(connId);
    void loadRemembered(
      activeConnection.distant,
      connId,
      "databases",
      () => fetchDatabases(connId),
      (dbs) => setDatabasesByConn((prev) => ({ ...prev, [connId]: dbs }))
    )
      .catch(() => {
        // Gracefully fall back to connection string InitialCatalog
      })
      .finally(() => {
        setLoadingDatabasesFor((curr) => (curr === connId ? null : curr));
      });
  }, [activeConnection?.id, databasesByConn]);

  const updateTab = useCallback(
    (tabId: string, updater: (t: QueryTab) => QueryTab) => {
      setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
    },
    []
  );

  const pushHistory = useCallback((entry: QueryHistoryEntry) => {
    setHistory((prev) => [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES));
  }, []);

  const releasePinnedSessionIfOpen = useCallback((tab: QueryTab) => {
    if (tab.usePinnedSession && isTauriRuntime()) {
      void closeSession(tab.id).catch(() => {});
    }
  }, []);

  /** A query needs a connection first: pick a saved one, or create the first. */
  const askForConnection = useCallback(() => {
    if (connections.length > 0) {
      setChangeConnectionOpen(true);
    } else {
      setEditingConnId(null);
      setModalOpen(true);
    }
  }, [connections.length]);

  const handleDisconnectAll = async () => {
    const running = tabs.filter((t) => t.isRunning).length;
    const inTransaction = tabs.filter((t) => t.openTransactionCount > 0).length;
    const losses = [
      running > 0 && `cancels ${running} running query(s)`,
      inTransaction > 0 && `ROLLS BACK open transactions in ${inTransaction} tab(s)`,
    ].filter(Boolean);
    if (losses.length > 0 && !window.confirm(`Disconnecting ${losses.join(" and ")}. Continue?`)) {
      return;
    }
    try {
      await disconnectAll();
      setTabs((prev) =>
        prev.map((t) => ({
          ...t,
          connectionId: null,
          databaseOverride: null,
          readOnlyOverride: null,
          openTransactionCount: 0,
        }))
      );
      setHostNotice("All queries disconnected. Choose a connection to run a query again.");
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectConnection = (connId: string) => {
    if (
      activeTab.openTransactionCount > 0 &&
      !window.confirm(
        `This tab has ${activeTab.openTransactionCount} open transaction(s). Changing the connection will ROLL BACK uncommitted changes. Continue?`
      )
    ) {
      return;
    }
    releasePinnedSessionIfOpen(activeTab);
    updateTab(activeTab.id, (t) => ({
      ...t,
      connectionId: connId,
      databaseOverride: null,
      readOnlyOverride: null,
      openTransactionCount: 0,
    }));
  };

  const handleSelectDatabase = (dbName: string) => {
    releasePinnedSessionIfOpen(activeTab);
    updateTab(activeTab.id, (t) => ({
      ...t,
      databaseOverride: dbName,
      openTransactionCount: 0,
    }));
  };

  const handleTogglePinnedSession = () => {
    if (activeTab.usePinnedSession) {
      if (
        activeTab.openTransactionCount > 0 &&
        !window.confirm(
          `This tab has ${activeTab.openTransactionCount} open transaction(s). Unpinning will close the session and ROLL BACK uncommitted changes. Continue?`
        )
      ) {
        return;
      }
      releasePinnedSessionIfOpen(activeTab);
      updateTab(activeTab.id, (t) => ({
        ...t,
        usePinnedSession: false,
        openTransactionCount: 0,
      }));
    } else {
      updateTab(activeTab.id, (t) => ({
        ...t,
        usePinnedSession: true,
      }));
    }
  };

  const handleClearTokenCache = async () => {
    if (
      tabs.some((t) => t.usePinnedSession) &&
      !window.confirm(
        "Pinned sessions signed in with Entra ID will close: their #temp tables are lost and open transactions ROLL BACK. Continue?"
      )
    ) {
      return;
    }
    try {
      const res = await clearTokenCache();
      const closed = new Set(res.closedSessionIds);
      setTabs((prev) =>
        prev.map((t) => (closed.has(t.id) ? { ...t, openTransactionCount: 0 } : t))
      );
      // Reloads the database list, which signs in again and picks up newly granted databases
      setDatabasesByConn({});
      setHostNotice(
        res.warning ??
          "Entra token cache cleared. The next connection signs in again with your current permissions."
      );
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSavedConnection = (saved: SavedConnectionSummary) => {
    // It may point at another server now, or no longer be distant
    forgetSchema(saved.id);
    setConnections((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      const next = exists
        ? prev.map((c) => (c.id === saved.id ? saved : c))
        : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
    setDatabasesByConn((prev) => {
      const copy = { ...prev };
      delete copy[saved.id];
      return copy;
    });
    updateTab(activeTab.id, (t) => ({
      ...t,
      connectionId: saved.id,
      databaseOverride: null,
      readOnlyOverride: null,
      openTransactionCount: 0,
    }));
  };

  const handleDeleteConnection = async (id: string) => {
    const conn = connectionsById[id];
    if (!conn) return;
    if (
      !window.confirm(
        `Delete saved connection "${conn.name}" from Credential Manager?`
      )
    ) {
      return;
    }
    try {
      await deleteConnection(id);
      forgetSchema(id);
      setConnections((prev) => prev.filter((c) => c.id !== id));
      setTabs((prev) =>
        prev.map((t) => {
          if (t.connectionId === id) {
            releasePinnedSessionIfOpen(t);
            return {
              ...t,
              connectionId: null,
              databaseOverride: null,
              usePinnedSession: false,
              openTransactionCount: 0,
            };
          }
          return t;
        })
      );
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddTab = useCallback(() => {
    const next = createTab(
      `Query ${tabCounterRef.current++}`,
      activeTab.connectionId,
      "",
      { databaseOverride: activeTab.databaseOverride }
    );
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
  }, [activeTab.connectionId, activeTab.databaseOverride]);

  const handleOpenSqlInNewTab = useCallback(
    (title: string, sql: string, opts?: { filePath?: string | null }) => {
      const next = createTab(title, activeTab.connectionId, sql, {
        databaseOverride: activeTab.databaseOverride,
        filePath: opts?.filePath ?? null,
      });
      setTabs((prev) => [...prev, next]);
      setActiveTabId(next.id);
    },
    [activeTab.connectionId, activeTab.databaseOverride]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      if (tabs.length > 1) {
        delete cellIdsRef.current[tabId];
        setCellRuns(({ [tabId]: _closed, ...rest }) => rest);
      }
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const target = prev.find((t) => t.id === tabId);
        if (target) {
          releasePinnedSessionIfOpen(target);
        }
        const idx = prev.findIndex((t) => t.id === tabId);
        const filtered = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabId) {
          const fallback = filtered[Math.max(0, idx - 1)];
          setActiveTabId(fallback.id);
        }
        return filtered;
      });
    },
    [activeTabId, tabs.length, releasePinnedSessionIfOpen]
  );

  const handleOpenSqlFile = useCallback(async () => {
    try {
      const res = await openSqlScriptFromDisk();
      if (res.opened && res.content !== undefined) {
        handleOpenSqlInNewTab(res.name || "script.sql", res.content, {
          filePath: res.path ?? null,
        });
      }
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  }, [handleOpenSqlInNewTab]);

  const handleSaveSqlFile = useCallback(async (saveAs = false) => {
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    try {
      const defaultName = tab.title.endsWith(".sql")
        ? tab.title
        : `${tab.title.replace(/\s+/g, "_").toLowerCase()}.sql`;
      const res = await saveSqlScriptToDisk(tab.sql, tab.filePath, defaultName, saveAs);
      if (res.saved) {
        updateTab(tab.id, (t) => ({
          ...t,
          title: res.name || t.title,
          filePath: res.path ?? t.filePath,
          savedSql: t.sql,
        }));
      }
    } catch (err) {
      setHostNotice(err instanceof Error ? err.message : String(err));
    }
  }, [tabs, activeTabId, updateTab]);

  const runExecuteInternal = useCallback(
    async (
      tab: QueryTab,
      sqlToRun: string,
      confirmDangerousWrite: boolean,
      /** A notebook cell shows its own result, so the tab's stays as it was. */
      cellId?: string
    ): Promise<boolean> => {
      if (!tab.connectionId) return false;
      const conn = connectionsById[tab.connectionId];
      const queryId = crypto.randomUUID();
      const readOnly = tab.readOnlyOverride ?? conn?.readOnly ?? false;
      const dbOverride = tab.databaseOverride ?? null;

      const setCellRun = (run: Partial<CellRun> | null) => {
        if (!cellId) return;
        setCellRuns((prev) => {
          const { [cellId]: old, ...others } = prev[tab.id] ?? {};
          const blank: CellRun = { order: 0, sql: sqlToRun, startedAt: null, result: null, error: null };
          return { ...prev, [tab.id]: run ? { ...others, [cellId]: { ...blank, ...old, ...run } } : others };
        });
      };

      lastRunSqlRef.current = sqlToRun;
      // Command line keeps the editor in view and reports the outcome in the status bar
      if (layoutRef.current !== "command") setResultsOpen(true);
      setCellRun({ order: cellOrderRef.current++, sql: sqlToRun, startedAt: Date.now(), result: null, error: null });
      updateTab(tab.id, (t) => ({
        ...t,
        isRunning: true,
        runningStartedAt: Date.now(),
        activeQueryId: queryId,
        lastError: cellId ? t.lastError : null,
      }));

      try {
        const res = await executeQuery({
          queryId,
          connectionId: tab.connectionId,
          sql: sqlToRun,
          readOnly,
          commandTimeoutSeconds: tab.commandTimeoutSeconds,
          maxRowsPerResultSet: maxRowsFor(tab, conn),
          databaseOverride: dbOverride,
          includeStatistics: tab.includeStatistics,
          confirmDangerousWrite,
          sessionId: tab.usePinnedSession ? tab.id : null,
          usePinnedSession: tab.usePinnedSession,
        });

        if (res.requiresDangerousWriteConfirmation && !confirmDangerousWrite) {
          updateTab(tab.id, (t) => ({
            ...t,
            isRunning: false,
            runningStartedAt: null,
            activeQueryId: null,
          }));
          setCellRun(null);
          setPendingDanger({
            cellId,
            tabId: tab.id,
            connectionId: tab.connectionId,
            sql: sqlToRun,
            warning:
              res.dangerousWriteWarning ??
              "Detected UPDATE or DELETE without a WHERE clause.",
          });
          return false;
        }
        const ok = !failed(res);
        if (!ok) setResultsOpen(true);
        if (layoutRef.current === "results") {
          setFoldedTabId(ok && res.resultSets.length > 0 ? tab.id : null);
        }
        setCellRun({ startedAt: null, result: res });

        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          activeQueryId: null,
          openTransactionCount: res.openTransactionCount ?? 0,
          ...(cellId ? {} : { lastResult: res, lastRunSql: sqlToRun, lastError: null }),
        }));

        const totalRows = res.resultSets.reduce(
          (sum, rs) => sum + rs.rows.length,
          res.totalRowsAffected
        );
        const hasError = res.messages.some((m) => m.severity === "error");
        pushHistory({
          id: queryId,
          timestamp: new Date().toLocaleTimeString(),
          connectionId: tab.connectionId,
          connectionName: conn?.name ?? "Unknown",
          environment: conn?.environment ?? "dev",
          database: dbOverride || conn?.initialCatalog || "",
          sql: sqlToRun,
          elapsedMs: res.elapsedMs,
          rowCount: totalRows,
          status: res.blockedByReadOnlyGuard
            ? "blocked"
            : res.cancelled
              ? "cancelled"
              : hasError
                ? "error"
                : "ok",
        });
        return ok;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        setResultsOpen(true);
        setFoldedTabId(null);
        setCellRun({ startedAt: null, error: errMsg });
        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          activeQueryId: null,
          lastError: cellId ? t.lastError : errMsg,
        }));
        pushHistory({
          id: queryId,
          timestamp: new Date().toLocaleTimeString(),
          connectionId: tab.connectionId,
          connectionName: conn?.name ?? "Unknown",
          environment: conn?.environment ?? "dev",
          database: dbOverride || conn?.initialCatalog || "",
          sql: sqlToRun,
          elapsedMs: 0,
          rowCount: 0,
          status: "error",
        });
        return false;
      }
    },
    [connectionsById, updateTab, pushHistory]
  );

  const handleRunCell = useCallback(
    async (cellId: string, sql: string): Promise<boolean> => {
      const tab = tabs.find((t) => t.id === activeTabId);
      if (!tab || tab.isRunning) return false;
      if (!tab.connectionId) {
        askForConnection();
        return false;
      }
      return runExecuteInternal(tab, sql, false, cellId);
    },
    [tabs, activeTabId, runExecuteInternal, askForConnection]
  );

  const handleExecute = useCallback(
    async (sqlOverride?: string) => {
      if (layoutRef.current === "compare") return compareRef.current?.run();
      if (layoutRef.current === "notebook") return notebookRef.current?.runFocused();
      const tab = tabs.find((t) => t.id === activeTabId);
      if (!tab || tab.isRunning) return;
      if (!tab.connectionId) {
        askForConnection();
        return;
      }

      const sqlToRun =
        sqlOverride ?? editorRef.current?.getExecutionSql() ?? tab.sql;
      await runExecuteInternal(tab, sqlToRun, false);
    },
    [tabs, activeTabId, runExecuteInternal, askForConnection]
  );

  /** The selection or the whole query; in the notebook, of the cell in use. */
  const currentSql = (tab: QueryTab) =>
    (layoutRef.current === "notebook" ? notebookRef.current?.focusedSql() : editorRef.current?.getExecutionSql()) ?? tab.sql;

  const handleStreamExport = useCallback(
    async (format: "csv" | "json") => {
      const tab = tabs.find((t) => t.id === activeTabId);
      if (!tab || tab.isRunning) return;
      if (!tab.connectionId) {
        askForConnection();
        return;
      }

      try {
        const outputPath = await pickStreamingExportPath(
          format,
          tab.title.replace(/\s+/g, "_").replace(/\.sql$/i, "").toLowerCase()
        );
        if (!outputPath) return;

        const sqlToRun = currentSql(tab);
        const queryId = crypto.randomUUID();
        const conn = connectionsById[tab.connectionId];
        const readOnly = tab.readOnlyOverride ?? conn?.readOnly ?? false;

        lastRunSqlRef.current = sqlToRun;
        setResultsOpen(true);
        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: true,
          runningStartedAt: Date.now(),
          activeQueryId: queryId,
          lastError: null,
        }));

        const exp = await exportQueryToFile({
          queryId,
          connectionId: tab.connectionId,
          sql: sqlToRun,
          outputPath,
          format,
          readOnly,
          commandTimeoutSeconds: tab.commandTimeoutSeconds,
          databaseOverride: tab.databaseOverride ?? null,
        });

        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          activeQueryId: null,
          lastResult: {
            queryId,
            resultSets: [],
            messages: [
              {
                severity: exp.success ? "info" : "error",
                text: exp.success
                  ? `Streamed ${exp.rowsExported.toLocaleString()} row(s) directly to ${exp.outputPath} in ${exp.elapsedMs} ms (O(1) RAM).`
                  : exp.errorMessage || "Streaming export failed.",
              },
            ],
            elapsedMs: exp.elapsedMs,
            totalRowsAffected: 0,
            cancelled: !!exp.cancelled,
            blockedByReadOnlyGuard: exp.blockedByReadOnlyGuard,
            guardReason: exp.guardReason,
          },
        }));
      } catch (err) {
        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          activeQueryId: null,
          lastError: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [tabs, activeTabId, connectionsById, updateTab, askForConnection]
  );

  const handleEstimatedPlan = useCallback(
    async (sqlOverride?: string) => {
      const tab = tabs.find((t) => t.id === activeTabId);
      if (!tab || tab.isRunning) return;
      if (!tab.connectionId) {
        askForConnection();
        return;
      }

      const sqlToRun = sqlOverride ?? currentSql(tab);
      setResultsOpen(true);
      updateTab(tab.id, (t) => ({
        ...t,
        isRunning: true,
        runningStartedAt: Date.now(),
        lastError: null,
      }));

      try {
        const plan = await fetchEstimatedPlan({
          connectionId: tab.connectionId,
          sql: sqlToRun,
          databaseOverride: tab.databaseOverride ?? null,
        });
        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          lastPlan: plan,
          lastError: null,
        }));
      } catch (err) {
        updateTab(tab.id, (t) => ({
          ...t,
          isRunning: false,
          runningStartedAt: null,
          lastError: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [tabs, activeTabId, updateTab, askForConnection]
  );

  const handleCancel = useCallback(async () => {
    if (comparing) return compareRef.current?.cancel();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab?.isRunning || !tab.activeQueryId) return;
    try {
      await cancelQuery(tab.activeQueryId);
    } catch {
      // Best-effort cancellation
    }
  }, [tabs, activeTabId, comparing]);

  /** One bar and Command line put the keyboard where it is of use. */
  const toggleResults = useCallback(() => {
    // At once, so a palette opened right after keeps its focus
    flushSync(() => setResultsOpen(!resultsOpen));
    if (resultsOpen) editorRef.current?.focus();
  }, [resultsOpen]);

  const dialogOpen =
    paletteOpen ||
    modalOpen ||
    snippetsOpen ||
    changeConnectionOpen ||
    optionsOpen ||
    displayOpen ||
    shortcutsOpen ||
    pendingDanger !== null;

  // F5 runs the query wherever the keyboard is: several layouts hide the editor, and the web view would reload
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "F5" || e.ctrlKey || e.metaKey || e.altKey) return;
      const taken = e.defaultPrevented;
      e.preventDefault();
      if (taken || e.repeat || dialogOpen) return;
      if (e.shiftKey) void handleCancel();
      else void handleExecute();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, handleCancel, handleExecute]);

  // Global SSMS keyboard shortcuts + Editor font zoom (Ctrl+ / Ctrl- / Ctrl+0)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();

      // Ctrl+C cancels a running query, unless there is other text selected to copy or the editor already
      // used the key (Ctrl+K, Ctrl+C comments lines). Running a selection leaves it selected, so the
      // statement that is running does not count as text to copy.
      if (key === "c" && !e.shiftKey && !e.defaultPrevented) {
        const runningSqlSelected =
          !!document.activeElement?.closest(".monaco-editor") &&
          editorRef.current?.getExecutionSql() === lastRunSqlRef.current;
        if (
          (comparing || (activeTab.isRunning && activeTab.activeQueryId)) &&
          (runningSqlSelected || !hasTextSelection())
        ) {
          e.preventDefault();
          void handleCancel();
        }
        return;
      }

      if (key === "=" || key === "+") {
        e.preventDefault();
        setEditorFontSize((s) => Math.min(MAX_FONT_SIZE, s + 1));
      } else if (key === "-") {
        e.preventDefault();
        setEditorFontSize((s) => Math.max(MIN_FONT_SIZE, s - 1));
      } else if (key === "0") {
        e.preventDefault();
        setEditorFontSize(13);
      } else if (key === "n") {
        e.preventDefault();
        handleAddTab();
      } else if (key === "w") {
        e.preventDefault();
        handleCloseTab(activeTabId);
      } else if (key === "r") {
        e.preventDefault();
        toggleResults();
      } else if (key === "o") {
        e.preventDefault();
        void handleOpenSqlFile();
      } else if (key === "s") {
        e.preventDefault();
        void handleSaveSqlFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTabId,
    activeTab.isRunning,
    activeTab.activeQueryId,
    handleAddTab,
    handleCancel,
    handleCloseTab,
    handleOpenSqlFile,
    handleSaveSqlFile,
    comparing,
    toggleResults,
  ]);

  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = mainSplitRef.current;
    if (!container) return;

    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (layoutRef.current === "side") {
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        setEditorWidthPct(Math.max(20, Math.min(80, pct)));
        return;
      }
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setEditorHeightPct(Math.max(20, Math.min(82, pct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;

    const onMove = (ev: MouseEvent) => {
      const next = startW + (ev.clientX - startX);
      setSidebarWidth(Math.max(210, Math.min(480, next)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const closeDialog = (setDialogOpen: (open: boolean) => void) => {
    setDialogOpen(false);
    editorRef.current?.focus();
  };

  const pendingDangerConn = pendingDanger
    ? connectionsById[pendingDanger.connectionId]
    : null;

  const changeColumnFormat = (key: string, format: ColumnFormat) => setColumnFormats((prev) => ({ ...prev, [key]: format }));
  const databases = activeConnection ? databasesByConn[activeConnection.id] ?? [] : [];
  const toggleReadOnly = () => updateTab(activeTab.id, (t) => ({ ...t, readOnlyOverride: !effectiveReadOnly }));
  const insertSql = (sql: string) =>
    (layout === "notebook" ? notebookRef.current : editorRef.current)?.insertAtCursor(sql);

  const folded = layout === "results" && resultsOpen && foldedTabId === activeTab.id;
  const editQuery = () => {
    flushSync(() => {
      setFoldedTabId(null);
      if (layout === "onebar") setResultsOpen(false);
    });
    editorRef.current?.focus();
  };
  /** The query is out of sight, so one line above the results says which it was. */
  const showSummary = folded || (layout === "onebar" && resultsOpen);
  const editorHidden = showSummary || layout === "notebook";
  const showResults = resultsOpen && layout !== "notebook" && layout !== "compare";
  const editorSize = !(showResults || layout === "compare")
    ? { height: "100%", width: "100%" }
    : layout === "side"
      ? { width: `${editorWidthPct}%` }
      : { height: `${layout === "compare" ? 34 : editorHeightPct}%` };

  const outcome = (): { text: string; bad: boolean } | null => {
    const res = activeTab.lastResult;
    if (activeTab.isRunning) return { text: "Running…", bad: false };
    if (activeTab.lastError) return { text: activeTab.lastError, bad: true };
    if (!res) return null;
    if (failed(res)) return { text: activeErrorMessages[0]?.text ?? res.guardReason ?? "Cancelled", bad: true };
    const rows = res.resultSets.reduce((n, r) => n + r.rows.length, 0);
    const what = res.resultSets.length ? `${rows.toLocaleString()} rows` : "Done";
    return { text: `${what}, ${res.elapsedMs.toLocaleString()} ms`, bad: false };
  };

  /** What the Command line layout finds besides commands. */
  const findings = (): Finding[] => [
    ...(sidebarRef.current?.objects() ?? []).map((obj) => {
      const readable = obj.objectType === "TABLE" || obj.objectType === "VIEW";
      return {
        id: `object-${obj.objectType}-${obj.schema}.${obj.name}`,
        group: obj.objectType[0] + obj.objectType.slice(1).toLowerCase(),
        label: `${obj.schema}.${obj.name}`,
        run: () => sidebarRef.current?.open(obj),
        insert: readable
          ? () =>
              void sidebarRef.current
                ?.columnNames(obj)
                .then((names) => insertSql(names.map((n) => `[${n.replace(/]/g, "]]")}]`).join(", ")))
                .catch((err) => setHostNotice(err instanceof Error ? err.message : String(err)))
          : undefined,
      };
    }),
    ...history.map((h) => ({
      id: `history-${h.id}`,
      group: "History",
      label: `${firstSqlLine(h.sql).slice(0, 90)} (${h.timestamp}, ${h.connectionName})`,
      run: () => handleOpenSqlInNewTab(`History ${h.timestamp}`, h.sql),
    })),
  ];

  const railItems = [
    { label: "Objects", title: "Object Explorer", Icon: RAIL_ICONS.objects, on: sidebarOpen, onClick: () => setSidebarOpen((o) => !o) },
    { label: "Open", title: "Open a .sql script (Ctrl+O)", Icon: RAIL_ICONS.open, onClick: () => void handleOpenSqlFile() },
    { label: "Save", title: "Save this script (Ctrl+S)", Icon: RAIL_ICONS.save, onClick: () => void handleSaveSqlFile() },
    { label: "Snippets", title: "DBA diagnostic snippets (Ctrl+K, Ctrl+X in the editor)", Icon: RAIL_ICONS.snippets, onClick: () => setSnippetsOpen(true) },
    { label: "History", title: "Query history, kept in memory only", Icon: RAIL_ICONS.history, on: historyOpen, onClick: () => setHistoryOpen((o) => !o) },
    { label: "Keys", title: "Keyboard shortcuts (F1)", Icon: RAIL_ICONS.keys, onClick: () => setShortcutsOpen(true) },
  ];

  const canRun = (layout === "compare" || activeConnection !== null) && !activeTab.isRunning && !comparing;
  const menus: Menu[] = [
    {
      label: "File",
      accessKey: "f",
      items: [
        { label: "Open...", accessKey: "o", shortcut: "Ctrl+O", onSelect: () => void handleOpenSqlFile() },
        { label: "Save", accessKey: "s", shortcut: "Ctrl+S", onSelect: () => void handleSaveSqlFile() },
        { label: "Save As...", accessKey: "a", onSelect: () => void handleSaveSqlFile(true) },
      ],
    },
    {
      label: "Query",
      accessKey: "q",
      items: [
        {
          label: "Disconnect All Queries",
          accessKey: "d",
          disabled: tabs.every((t) => !t.connectionId),
          onSelect: () => void handleDisconnectAll(),
        },
        {
          label: "Change Connection...",
          accessKey: "c",
          disabled: activeTab.isRunning,
          onSelect: askForConnection,
        },
        {
          label: "Execute",
          accessKey: "x",
          shortcut: "F5",
          startsGroup: true,
          disabled: !canRun,
          onSelect: () => void handleExecute(),
        },
        {
          label: "Cancel Executing Query",
          accessKey: "e",
          shortcut: "Shift+F5",
          disabled: !activeTab.activeQueryId && !comparing,
          onSelect: () => void handleCancel(),
        },
        {
          label: "Display Estimated Plan",
          accessKey: "p",
          shortcut: "Ctrl+L",
          disabled: !canRun,
          onSelect: () => void handleEstimatedPlan(),
        },
      ],
    },
    {
      label: "Tools",
      accessKey: "t",
      items: [
        {
          label: "Clear Entra Token Cache",
          accessKey: "c",
          onSelect: () => void handleClearTokenCache(),
        },
        {
          label: "Options...",
          accessKey: "o",
          startsGroup: true,
          onSelect: () => setOptionsOpen(true),
        },
      ],
    },
  ];

  /** Everything the palette runs: the menus' own items first, then what the bars and dialogs do. */
  const commands = (): Command[] => {
    const on = (current: boolean, label: string) => (current ? `${label} (on)` : label);
    const show = (next: Partial<Display>) => handleDisplayChange({ ...display, ...next });
    return [
      ...menus.flatMap((menu) =>
        menu.items.map((item) => ({
          id: `${menu.label}-${item.accessKey}`,
          group: menu.label,
          label: item.label.replace("...", "…"),
          hotkey: item.shortcut,
          disabled: item.disabled,
          run: item.onSelect,
        }))
      ),
      { id: "tab-new", group: "Tab", label: "New query tab", hotkey: "Ctrl+N", run: handleAddTab },
      { id: "tab-close", group: "Tab", label: "Close this tab", hotkey: "Ctrl+W", disabled: tabs.length < 2, run: () => handleCloseTab(activeTabId) },
      ...tabs
        .filter((t) => t.id !== activeTabId)
        .map((t) => ({ id: `tab-${t.id}`, group: "Tab", label: `Go to ${t.title}`, run: () => setActiveTabId(t.id) })),
      { id: "read-only", group: "Query", label: on(effectiveReadOnly, "Read-Only mode"), run: toggleReadOnly },
      { id: "statistics", group: "Query", label: on(activeTab.includeStatistics, "Include statistics"), run: () => updateTab(activeTab.id, (t) => ({ ...t, includeStatistics: !t.includeStatistics })) },
      { id: "view-sidebar", group: "View", label: on(sidebarOpen, "Object Explorer"), run: () => setSidebarOpen((o) => !o) },
      { id: "pinned", group: "Query", label: on(activeTab.usePinnedSession, "Pinned session"), run: handleTogglePinnedSession },
      ...(["csv", "json"] as const).map((format) => ({ id: `stream-${format}`, group: "Query", label: `Stream query to ${format.toUpperCase()}…`, disabled: !canRun || layout === "compare", run: () => void handleStreamExport(format) })),
      ...(layout === "notebook" ? [{ id: "run-all", group: "Query", label: "Run every query in this notebook", disabled: !canRun, run: () => notebookRef.current?.runAll() }] : []),
      ...LAYOUTS.map((l) => ({ id: `layout-${l.id}`, group: "Layout", label: on(chosenLayout === l.id, l.label), run: () => changeLayout(l.id) })),
      { id: "view-results", group: "View", label: on(resultsOpen, "Results pane"), hotkey: "Ctrl+R", run: toggleResults },
      { id: "view-history", group: "View", label: on(historyOpen, "Query history"), run: () => setHistoryOpen((o) => !o) },
      { id: "view-stack", group: "View", label: on(stackResults, "Stack result sets"), run: toggleStackResults },
      { id: "view-inline", group: "View", label: on(inlineMessages, "Messages between results"), run: toggleInlineMessages },
      { id: "connection-new", group: "Connect", label: "New connection…", run: () => { setEditingConnId(null); setModalOpen(true); } },
      { id: "connection-edit", group: "Connect", label: "Edit this connection…", disabled: !activeConnection, run: () => { setEditingConnId(activeTab.connectionId); setModalOpen(true); } },
      ...connections
        .filter((c) => c.id !== activeTab.connectionId)
        .map((c) => ({ id: `connection-${c.id}`, group: "Connect", label: `[${c.environment.toUpperCase()}] ${c.name}`, disabled: activeTab.isRunning, run: () => handleSelectConnection(c.id) })),
      { id: "snippets", group: "Snippet", label: "Browse the DBA snippets…", hotkey: "Ctrl+K, Ctrl+X", run: () => setSnippetsOpen(true) },
      ...DBA_SNIPPETS.map((s) => ({ id: `snippet-${s.id}`, group: "Snippet", label: s.title, run: () => handleOpenSqlInNewTab(s.title, s.sql) })),
      ...THEMES.map((t) => ({ id: `theme-${t.id}`, group: "Theme", label: on(display.theme === t.id, t.label), run: () => show({ theme: t.id }) })),
      ...HEADERS.map((h) => ({ id: `header-${h.id}`, group: "Header", label: on(display.header === h.id, h.label), run: () => show({ header: h.id }) })),
      ...DENSITIES.map((d) => ({ id: `density-${d.id}`, group: "Density", label: on(display.density === d.id, d.label), run: () => show({ density: d.id }) })),
      ...TEXT_SIZES.map((z) => ({ id: `text-${z.id}`, group: "Text size", label: on(display.text === z.id, z.label), run: () => show({ text: z.id }) })),
      ...BUTTON_SIZES.map((b) => ({ id: `buttons-${b.id}`, group: "Buttons", label: on(display.buttons === b.id, b.label), run: () => show({ buttons: b.id }) })),
      { id: "display", group: "Help", label: "Display settings…", run: () => setDisplayOpen(true) },
      { id: "shortcuts", group: "Help", label: "Keyboard shortcuts…", hotkey: allKeysLabel(STANDARD.help.keys), run: () => setShortcutsOpen(true) },
    ];
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-950 text-ink-100 overflow-hidden">
      {isSlim(layout) ? (
        <SlimBar
          menus={menus}
          suspended={dialogOpen}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenDisplaySettings={() => setDisplayOpen(true)}
          connections={connections}
          activeConnection={activeConnection}
          databases={databases}
          activeDatabase={activeDatabase}
          onSelectConnection={handleSelectConnection}
          onSelectDatabase={handleSelectDatabase}
          tabs={tabs}
          activeTab={activeTab}
          onSelectTab={setActiveTabId}
          onAddTab={handleAddTab}
          view={layout === "onebar" ? (resultsOpen ? "results" : "query") : null}
          onViewChange={(view) => (view === "results") !== resultsOpen && toggleResults()}
          effectiveReadOnly={effectiveReadOnly}
          onToggleReadOnly={toggleReadOnly}
          onEstimatedPlan={() => void handleEstimatedPlan()}
          onExecute={() => void handleExecute()}
          onCancel={() => void handleCancel()}
        />
      ) : (
        <>
          <MenuBar
            menus={menus}
            suspended={dialogOpen}
            onOpenPalette={() => setPaletteOpen(true)}
            onOpenDisplaySettings={() => setDisplayOpen(true)}
          />
          <ConnectionBar
            connections={connections}
            activeConnection={activeConnection}
            databases={databases}
            hideFileGroup={layout === "side"}
            comparing={layout === "compare"}
            activeDatabase={activeDatabase}
            loadingDatabases={
              !!activeConnection && loadingDatabasesFor === activeConnection.id
            }
            effectiveReadOnly={effectiveReadOnly || layout === "compare"}
            usePinnedSession={activeTab.usePinnedSession}
            openTransactionCount={activeTab.openTransactionCount}
            includeStatistics={activeTab.includeStatistics}
            stackResults={stackResults}
            inlineMessages={inlineMessages}
            onToggleStackResults={toggleStackResults}
            onToggleInlineMessages={toggleInlineMessages}
            isRunning={activeTab.isRunning || comparing}
            isDirty={isDirty}
            sidebarOpen={sidebarOpen}
            historyCount={history.length}
            historyOpen={historyOpen}
            theme={resolvedTheme}
            onToggleTheme={() =>
              handleDisplayChange({
                ...display,
                theme: isDarkTheme(resolvedTheme) ? "light" : "dark",
              })
            }
            onToggleSidebar={() => setSidebarOpen((o) => !o)}
            onSelectConnection={handleSelectConnection}
            onSelectDatabase={handleSelectDatabase}
            onNewConnection={() => {
              setEditingConnId(null);
              setModalOpen(true);
            }}
            onEditConnection={(id) => {
              setEditingConnId(id);
              setModalOpen(true);
            }}
            onClearTokenCache={() => void handleClearTokenCache()}
            onOpenSqlFile={() => void handleOpenSqlFile()}
            onSaveSqlFile={() => void handleSaveSqlFile()}
            onOpenSnippets={() => setSnippetsOpen(true)}
            onToggleHistory={() => setHistoryOpen((o) => !o)}
            onTogglePinnedSession={handleTogglePinnedSession}
            onToggleStatistics={() =>
              updateTab(activeTab.id, (t) => ({
                ...t,
                includeStatistics: !t.includeStatistics,
              }))
            }
            onToggleReadOnly={toggleReadOnly}
            onEstimatedPlan={() => void handleEstimatedPlan()}
            onStreamExport={(fmt) => void handleStreamExport(fmt)}
            onExecute={() => void handleExecute()}
            onCancel={() => void handleCancel()}
          />
        </>
      )}

      {hostNotice && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-200 text-[11px] flex items-center justify-between shrink-0">
          <span>{hostNotice}</span>
          <button
            type="button"
            onClick={() => setHostNotice(null)}
            className="text-amber-300 hover:text-amber-100 ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Body */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {layout === "side" && <SideRail items={railItems} />}
        {/* Hidden rather than removed: it also feeds the editor's completion and the palette. A slim window has no
            room beside it, so there it covers the query. */}
        <div
          hidden={!sidebarOpen}
          style={{ width: `${sidebarWidth}px` }}
          className={`shrink-0 h-full max-w-[85vw] ${isSlim(layout) ? "absolute left-0 top-0 z-20 shadow-2xl" : ""}`}
        >
          <Sidebar
            ref={sidebarRef}
            loadEverySchema={layout === "command"}
            connections={connections}
            activeConnection={activeConnection}
            activeDatabase={activeTab.databaseOverride}
            onSelectConnection={handleSelectConnection}
            onNewConnection={() => {
              setEditingConnId(null);
              setModalOpen(true);
            }}
            onEditConnection={(id) => {
              setEditingConnId(id);
              setModalOpen(true);
            }}
            onDeleteConnection={(id) => void handleDeleteConnection(id)}
            onInsertSql={insertSql}
            onOpenSqlInNewTab={(title, sql) => handleOpenSqlInNewTab(title, sql)}
          />
        </div>
        {sidebarOpen && isSlim(layout) && (
          <button type="button" aria-label="Close Object Explorer" className="absolute inset-0 z-10 bg-black/40" onClick={() => setSidebarOpen(false)} />
        )}
        {sidebarOpen && !isSlim(layout) && (
          <div
            onMouseDown={startHorizontalResize}
            className="pane-resizer-x shrink-0"
            title="Drag to resize Object Explorer"
          />
        )}

        {/* Query and results: one above the other, or beside each other. The editor stays mounted in every layout, so
            its undo history and cursor survive a change. */}
        <main
          ref={mainSplitRef}
          className={`flex-1 min-w-0 h-full flex overflow-hidden ${layout === "side" ? "flex-row" : "flex-col"}`}
        >
          {folded && (
            <TabStrip tabs={tabs} activeTabId={activeTab.id} connectionsById={connectionsById} onSelect={setActiveTabId} onAdd={handleAddTab} onClose={handleCloseTab} />
          )}
          {showSummary && (
            <QuerySummary
              sql={activeTab.lastRunSql ?? activeTab.sql}
              note={activeTab.lastResult && !activeTab.isRunning ? `ran in ${activeTab.lastResult.elapsedMs.toLocaleString()} ms` : ""}
              onEdit={editQuery}
            />
          )}
          <div style={editorSize} hidden={editorHidden} className="min-h-0 min-w-0 shrink-0">
            <QueryEditor
              ref={editorRef}
              tabs={tabs}
              activeTabId={activeTab.id}
              connectionsById={connectionsById}
              theme={resolvedTheme}
              fontSize={editorFontSize}
              errorMessages={activeErrorMessages}
              onSelectTab={setActiveTabId}
              onAddTab={handleAddTab}
              onCloseTab={handleCloseTab}
              onChangeSql={(tabId, sql) =>
                updateTab(tabId, (t) => ({ ...t, sql }))
              }
              onExecute={(sqlOverride) => void handleExecute(sqlOverride)}
              onEstimatedPlan={(sqlOverride) =>
                void handleEstimatedPlan(sqlOverride)
              }
              onCancel={() => void handleCancel()}
              onToggleResults={toggleResults}
              hideTabs={isSlim(layout)}
              detached={layout === "notebook"}
              onOpenSqlFile={() => void handleOpenSqlFile()}
              onSaveSqlFile={() => void handleSaveSqlFile()}
              onOpenSnippets={() => setSnippetsOpen(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              onOpenShortcuts={() => setShortcutsOpen(true)}
            />
          </div>

          {layout === "notebook" && (
            <>
              <TabStrip tabs={tabs} activeTabId={activeTab.id} connectionsById={connectionsById} onSelect={setActiveTabId} onAdd={handleAddTab} onClose={handleCloseTab} />
              <div className="flex-1 min-h-0">
                <NotebookView
                  key={activeTab.id}
                  ref={notebookRef}
                  tab={activeTab}
                  ids={(cellIdsRef.current[activeTab.id] ??= [])}
                  runs={cellRuns[activeTab.id] ?? {}}
                  theme={resolvedTheme}
                  fontSize={editorFontSize}
                  stackResults={stackResults}
                  inlineMessages={inlineMessages}
                  columnFormats={columnFormats}
                  onColumnFormatChange={changeColumnFormat}
                  onChangeSql={(sql) => updateTab(activeTab.id, (t) => ({ ...t, sql }))}
                  onRun={handleRunCell}
                  onEstimatedPlan={(sql) => void handleEstimatedPlan(sql)}
                />
              </div>
            </>
          )}

          {layout === "compare" && (
            <div className="flex-1 min-h-0 border-t border-border-subtle">
              <CompareView
                ref={compareRef}
                connections={connections}
                activeConnectionId={activeTab.connectionId}
                commandTimeoutSeconds={activeTab.commandTimeoutSeconds}
                getSql={() => editorRef.current?.getExecutionSql() ?? activeTab.sql}
                onRunningChange={setComparing}
                onHistory={pushHistory}
                onExit={() => changeLayout(beforeCompareRef.current)}
              />
            </div>
          )}

          {showResults && (
            <>
              {!showSummary && (
                <div
                  onMouseDown={startSplitResize}
                  className={`${layout === "side" ? "pane-resizer-x" : "pane-resizer-y"} shrink-0`}
                  title="Drag to resize Editor / Results panes"
                />
              )}
              <div className="flex-1 min-h-0 min-w-0">
                <ResultsPane
                  detail={layout === "results" ? "column" : layout === "docked" ? "record" : null}
                  isRunning={activeTab.isRunning}
                  runningStartedAt={activeTab.runningStartedAt}
                  result={activeTab.lastResult}
                  plan={activeTab.lastPlan}
                  error={activeTab.lastError}
                  formatScope={activeTab.id}
                  stackResults={stackResults}
                  inlineMessages={inlineMessages}
                  columnFormats={columnFormats}
                  onColumnFormatChange={changeColumnFormat}
                  onJumpToLine={(ln) => editorRef.current?.revealLine(ln)}
                />
              </div>
            </>
          )}
        </main>
      </div>

      {/* Compact Desktop Status Bar with Font Zoom, Timeout, Max Rows */}
      <footer className="h-7 px-3 bg-surface-900 border-t border-border-subtle flex items-center justify-between gap-3 text-[11px] text-ink-400 select-none shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="truncate">
            {activeConnection
              ? `${activeConnection.name} (${activeConnection.dataSource}${
                  activeDatabase ? ` / ${activeDatabase}` : ""
                })`
              : "Disconnected"}
          </span>
          {activeTab.usePinnedSession && (
            <span className="text-sky-400 font-mono text-[10px] shrink-0">
              Pinned Session
            </span>
          )}
          {layout === "command" && outcome() && (
            <span role="status" className={`truncate ${outcome()!.bad ? "text-red-300" : "text-ink-200"}`}>
              {outcome()!.text}
            </span>
          )}
          {!resultsOpen && layout !== "notebook" && layout !== "compare" && (
            <button
              type="button"
              onClick={toggleResults}
              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 shrink-0"
            >
              <PanelBottomOpen className="w-3 h-3" />
              Show Results (Ctrl+R)
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 font-mono text-[10.5px]">
          <button
            type="button"
            onClick={() => setEditorFontSize(13)}
            title="Editor font size (Ctrl+ / Ctrl- to zoom, click or Ctrl+0 to reset)"
            className="text-ink-400 hover:text-ink-200 transition-colors"
          >
            {editorFontSize}px
          </button>

          <label className="inline-flex items-center gap-1 text-ink-400">
            <span>Timeout:</span>
            <select
              aria-label="Command Timeout Seconds"
              value={activeTab.commandTimeoutSeconds}
              onChange={(e) =>
                updateTab(activeTab.id, (t) => ({
                  ...t,
                  commandTimeoutSeconds: Number(e.target.value),
                }))
              }
              className="bg-surface-950 border border-border-subtle rounded px-1 py-0.2 text-[10.5px] text-ink-200 focus:outline-none focus:border-sky-500"
            >
              <option value={0}>None</option>
              <option value={15}>15s</option>
              <option value={30}>30s</option>
              <option value={60}>60s</option>
              <option value={300}>5m</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1 text-ink-400">
            <span>Max Rows:</span>
            <select
              aria-label="Max Rows Per Result Set"
              value={maxRowsFor(activeTab, activeConnection)}
              onChange={(e) =>
                updateTab(activeTab.id, (t) => ({
                  ...t,
                  maxRowsPerResultSet: Number(e.target.value),
                }))
              }
              className="bg-surface-950 border border-border-subtle rounded px-1 py-0.2 text-[10.5px] text-ink-200 focus:outline-none focus:border-sky-500"
            >
              <option value={1_000}>1,000</option>
              <option value={10_000}>10,000</option>
              <option value={50_000}>50,000</option>
              <option value={100_000}>100,000</option>
              <option value={500_000}>500,000</option>
            </select>
          </label>

          <span className="hidden lg:inline text-ink-500 border-l border-border-subtle pl-3">
            {sidecarHealth
              ? `${sidecarHealth.runtime} • SqlClient ${sidecarHealth.sqlClientVersion}`
              : "Zero-Egress Desktop Mode"}
          </span>
        </div>
      </footer>

      <ConnectionModal
        open={modalOpen}
        editingConnectionId={editingConnId}
        onClose={() => setModalOpen(false)}
        onSaved={handleSavedConnection}
      />

      <HistoryDrawer
        open={historyOpen}
        entries={history}
        onClose={() => setHistoryOpen(false)}
        onOpenInTab={(entry) => {
          handleOpenSqlInNewTab(`History ${entry.timestamp}`, entry.sql);
          setHistoryOpen(false);
        }}
        onClear={() => setHistory([])}
      />

      <SnippetPalette
        open={snippetsOpen}
        onClose={() => setSnippetsOpen(false)}
        onInsertAtCursor={insertSql}
        onOpenInNewTab={(title, sql) => handleOpenSqlInNewTab(title, sql)}
      />

      {changeConnectionOpen && (
        <ChangeConnectionDialog
          connections={connections}
          currentId={activeTab.connectionId}
          onSelect={(id) => {
            closeDialog(setChangeConnectionOpen);
            if (id !== activeTab.connectionId) handleSelectConnection(id);
          }}
          onNewConnection={() => {
            setChangeConnectionOpen(false);
            setEditingConnId(null);
            setModalOpen(true);
          }}
          onClose={() => closeDialog(setChangeConnectionOpen)}
        />
      )}

      {optionsOpen && (
        <OptionsDialog
          layout={chosenLayout}
          onLayoutChange={changeLayout}
          theme={display.theme}
          onThemeChange={(theme: ThemeId) => handleDisplayChange({ ...display, theme })}
          fontSize={editorFontSize}
          minFontSize={MIN_FONT_SIZE}
          maxFontSize={MAX_FONT_SIZE}
          onFontSizeChange={setEditorFontSize}
          stackResults={stackResults}
          onToggleStackResults={toggleStackResults}
          inlineMessages={inlineMessages}
          onToggleInlineMessages={toggleInlineMessages}
          onClose={() => closeDialog(setOptionsOpen)}
        />
      )}

      {displayOpen && (
        <DisplaySettingsDialog
          display={display}
          onChange={handleDisplayChange}
          onOpenShortcuts={() => {
            setDisplayOpen(false);
            setShortcutsOpen(true);
          }}
          onClose={() => setDisplayOpen(false)}
        />
      )}

      {paletteOpen &&
        (layout === "command" ? (
          <FinderPalette findings={findings()} commands={commands()} onClose={() => setPaletteOpen(false)} />
        ) : (
          <CommandPalette commands={commands()} onClose={() => setPaletteOpen(false)} />
        ))}

      {shortcutsOpen && (
        <ShortcutsDialog
          items={SHORTCUT_ITEMS}
          onClose={() => setShortcutsOpen(false)}
        />
      )}

      {/* Dangerous Write (Missing WHERE) Confirmation Modal */}
      {pendingDanger && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-lg bg-surface-900 border border-red-500/50 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-red-500/15 border-b border-red-500/35 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-red-100">
                  Unfiltered Write Statement Detected
                </h2>
                {pendingDangerConn && (
                  <p className="text-[11px] text-red-200/80">
                    Target:{" "}
                    <strong className="uppercase">
                      [{pendingDangerConn.environment}]
                    </strong>{" "}
                    {pendingDangerConn.name}
                    {activeDatabase ? ` / ${activeDatabase}` : ""}
                  </p>
                )}
              </div>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-xs text-ink-100 leading-relaxed">
                {pendingDanger.warning}
              </p>

              <pre className="p-2.5 rounded bg-surface-950 border border-border-subtle font-mono text-[11px] text-amber-200 max-h-40 overflow-auto whitespace-pre-wrap">
                {pendingDanger.sql.trim()}
              </pre>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDanger(null)}
                  className="h-8 px-3.5 rounded bg-surface-800 hover:bg-surface-750 border border-border-strong text-xs font-medium text-ink-100 transition-colors"
                >
                  Cancel (Safe)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pending = pendingDanger;
                    setPendingDanger(null);
                    const tab = tabs.find((t) => t.id === pending.tabId);
                    if (tab) {
                      void runExecuteInternal(tab, pending.sql, true, pending.cellId);
                    }
                  }}
                  className="h-8 px-3.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors"
                >
                  Execute Anyway
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
