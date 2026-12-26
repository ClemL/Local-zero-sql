import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import * as monaco from "monaco-editor";
import { Loader2, Pin, Plus, X } from "lucide-react";
import { applyMonacoTheme, ensureMonacoConfigured, monacoThemeName } from "../monacoSetup";
import type {
  QueryMessage,
  QueryTab,
  SavedConnectionSummary,
  ShownTheme,
} from "../types";

export interface QueryEditorHandle {
  getExecutionSql: () => string;
  insertAtCursor: (text: string) => void;
  revealLine: (lineNumber: number) => void;
  focus: () => void;
}

interface QueryEditorProps {
  tabs: QueryTab[];
  activeTabId: string;
  connectionsById: Record<string, SavedConnectionSummary>;
  theme: ShownTheme;
  fontSize: number;
  errorMessages: QueryMessage[];
  onSelectTab: (id: string) => void;
  onAddTab: () => void;
  onCloseTab: (id: string) => void;
  onChangeSql: (tabId: string, sql: string) => void;
  onExecute: (sqlOverride?: string) => void;
  onEstimatedPlan: (sqlOverride?: string) => void;
  onCancel: () => void;
  onToggleResults: () => void;
  onOpenSqlFile: () => void;
  onSaveSqlFile: () => void;
  onOpenSnippets: () => void;
  onOpenPalette: () => void;
  onOpenShortcuts: () => void;
  hideTabs?: boolean;
  /** The text is being edited elsewhere (the notebook), so catch up only once this is shown again. */
  detached?: boolean;
}

interface TabStripProps {
  tabs: QueryTab[];
  activeTabId: string;
  connectionsById: Record<string, SavedConnectionSummary>;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClose: (id: string) => void;
}

/** The query tabs, above the editor or the notebook. */
export function TabStrip({ tabs, activeTabId, connectionsById, onSelect, onAdd, onClose }: TabStripProps) {
  return (
    <div className="flex h-9 items-center bg-surface-900 border-b border-border-subtle px-1 gap-0.5 overflow-x-auto shrink-0 select-none">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const isDirty = tab.sql !== tab.savedSql;
        const conn = tab.connectionId ? connectionsById[tab.connectionId] : null;
        const dotClass =
          conn?.environment === "prod"
            ? "bg-red-500"
            : conn?.environment === "staging"
              ? "bg-amber-400"
              : conn
                ? "bg-emerald-400"
                : "bg-ink-500";

        return (
          <div
            key={tab.id}
            onClick={() => onSelect(tab.id)}
            title={tab.filePath ?? tab.title}
            className={`group h-7 px-2.5 rounded-t flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors shrink-0 ${
              isActive
                ? "bg-surface-950 text-ink-50 border-sky-400"
                : "bg-transparent hover:bg-surface-850 text-ink-400 hover:text-ink-200 border-transparent"
            }`}
          >
            {tab.isRunning ? (
              <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" />
            ) : (
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
            )}
            {tab.usePinnedSession && (
              <Pin
                className={`w-2.5 h-2.5 shrink-0 ${
                  tab.openTransactionCount > 0 ? "text-red-400" : "text-sky-400"
                }`}
              />
            )}
            <span className="text-xs font-medium whitespace-nowrap">
              {tab.title}
              {isDirty && (
                <span className="text-sky-400 ml-1" title="Unsaved changes">
                  •
                </span>
              )}
            </span>
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.id);
                }}
                title="Close tab (Ctrl+W)"
                className="p-0.5 rounded opacity-60 hover:opacity-100 hover:bg-surface-750 transition-opacity"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={onAdd}
        title="New Query Tab (Ctrl+N)"
        className="h-7 w-7 ml-0.5 rounded flex items-center justify-center text-ink-400 hover:text-ink-100 hover:bg-surface-850 transition-colors shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export const QueryEditor = forwardRef<QueryEditorHandle, QueryEditorProps>(
  function QueryEditor(
    {
      tabs,
      activeTabId,
      connectionsById,
      theme,
      fontSize,
      errorMessages,
      onSelectTab,
      onAddTab,
      onCloseTab,
      onChangeSql,
      onExecute,
      onEstimatedPlan,
      onCancel,
      onToggleResults,
      onOpenSqlFile,
      onSaveSqlFile,
      onOpenSnippets,
      onOpenPalette,
      onOpenShortcuts,
      hideTabs = false,
      detached = false,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
    const viewStatesRef = useRef<
      Map<string, monaco.editor.ICodeEditorViewState | null>
    >(new Map());

    const activeTabIdRef = useRef(activeTabId);
    activeTabIdRef.current = activeTabId;

    const onChangeSqlRef = useRef(onChangeSql);
    onChangeSqlRef.current = onChangeSql;

    const onExecuteRef = useRef(onExecute);
    onExecuteRef.current = onExecute;

    const onEstimatedPlanRef = useRef(onEstimatedPlan);
    onEstimatedPlanRef.current = onEstimatedPlan;

    const onCancelRef = useRef(onCancel);
    onCancelRef.current = onCancel;

    const onToggleResultsRef = useRef(onToggleResults);
    onToggleResultsRef.current = onToggleResults;

    const onOpenSqlFileRef = useRef(onOpenSqlFile);
    onOpenSqlFileRef.current = onOpenSqlFile;

    const onSaveSqlFileRef = useRef(onSaveSqlFile);
    onSaveSqlFileRef.current = onSaveSqlFile;

    const onOpenSnippetsRef = useRef(onOpenSnippets);
    onOpenSnippetsRef.current = onOpenSnippets;

    const onOpenPaletteRef = useRef(onOpenPalette);
    onOpenPaletteRef.current = onOpenPalette;

    const onOpenShortcutsRef = useRef(onOpenShortcuts);
    onOpenShortcutsRef.current = onOpenShortcuts;

    const getSelectionOrAll = (): string => {
      const editor = editorRef.current;
      if (!editor) return "";
      const model = editor.getModel();
      if (!model) return "";
      const selection = editor.getSelection();
      if (selection && !selection.isEmpty()) {
        return model.getValueInRange(selection);
      }
      return model.getValue();
    };

    useImperativeHandle(ref, () => ({
      getExecutionSql: getSelectionOrAll,
      insertAtCursor: (text: string) => {
        const editor = editorRef.current;
        if (!editor) return;
        const selection = editor.getSelection();
        if (!selection) return;
        editor.executeEdits("schema-insert", [
          { range: selection, text, forceMoveMarkers: true },
        ]);
        editor.focus();
      },
      revealLine: (lineNumber: number) => {
        const editor = editorRef.current;
        const model = editor?.getModel();
        if (!editor || !model) return;
        const clamped = Math.max(1, Math.min(model.getLineCount(), lineNumber));
        editor.revealLineInCenter(clamped);
        editor.setPosition({ lineNumber: clamped, column: 1 });
        editor.focus();
      },
      focus: () => {
        editorRef.current?.focus();
      },
    }));

    // Mount single Monaco editor instance once
    useEffect(() => {
      if (!containerRef.current) return;
      ensureMonacoConfigured();

      const editor = monaco.editor.create(containerRef.current, {
        theme: monacoThemeName(theme),
        language: "sql",
        automaticLayout: false,
        fontSize,
        lineHeight: Math.round(fontSize * 1.54),
        fontFamily:
          "'Cascadia Code', 'Cascadia Mono', Consolas, ui-monospace, SFMono-Regular, Menlo, 'Liberation Mono', monospace",
        fontLigatures: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderWhitespace: "selection",
        tabSize: 4,
        insertSpaces: true,
        wordWrap: "off",
        padding: { top: 8, bottom: 8 },
        smoothScrolling: true,
        cursorBlinking: "smooth",
        quickSuggestions: { other: true, comments: false, strings: false },
      });

      editorRef.current = editor;

      // F1 opens LocalZeroSQL's Keyboard shortcuts dialog rather than Monaco's command palette
      editor.addCommand(monaco.KeyCode.F1, () => {
        onOpenShortcutsRef.current();
      });

      // SSMS-aligned keybindings
      editor.addCommand(monaco.KeyCode.F5, () => {
        onExecuteRef.current(getSelectionOrAll());
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        onExecuteRef.current(getSelectionOrAll());
      });
      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F5, () => {
        onCancelRef.current();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyL, () => {
        onEstimatedPlanRef.current(getSelectionOrAll());
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyR, () => {
        onToggleResultsRef.current();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyO, () => {
        onOpenSqlFileRef.current();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSaveSqlFileRef.current();
      });
      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP,
        () => {
          onOpenPaletteRef.current();
        }
      );
      // Ctrl+K starts the comment keys here, as in SSMS; Ctrl+K, Ctrl+X is its Insert Snippet
      editor.addCommand(
        monaco.KeyMod.chord(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK,
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyX
        ),
        () => {
          onOpenSnippetsRef.current();
        }
      );
      editor.addCommand(
        monaco.KeyMod.chord(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK,
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyC
        ),
        () => {
          void editor.getAction("editor.action.addCommentLine")?.run();
        }
      );
      editor.addCommand(
        monaco.KeyMod.chord(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK,
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyU
        ),
        () => {
          void editor.getAction("editor.action.removeCommentLine")?.run();
        }
      );

      const contentSub = editor.onDidChangeModelContent(() => {
        const model = editor.getModel();
        if (!model) return;
        // Clear stale red squiggles once user edits SQL
        monaco.editor.setModelMarkers(model, "sql-engine", []);
        onChangeSqlRef.current(activeTabIdRef.current, model.getValue());
      });

      const ro = new ResizeObserver(() => {
        editor.layout();
      });
      ro.observe(containerRef.current);

      return () => {
        ro.disconnect();
        contentSub.dispose();
        editor.dispose();
        editorRef.current = null;
        for (const model of modelsRef.current.values()) {
          model.dispose();
        }
        modelsRef.current.clear();
        viewStatesRef.current.clear();
      };
    }, []);

    // Live sync Monaco theme & font size
    useEffect(() => {
      applyMonacoTheme(theme);
    }, [theme]);

    useEffect(() => {
      editorRef.current?.updateOptions({
        fontSize,
        lineHeight: Math.round(fontSize * 1.54),
      });
    }, [fontSize]);

    // Synchronize Monaco models when tabs change
    useEffect(() => {
      const editor = editorRef.current;
      if (!editor || detached) return;

      const tabIds = new Set(tabs.map((t) => t.id));
      for (const [id, model] of modelsRef.current.entries()) {
        if (!tabIds.has(id)) {
          if (editor.getModel() === model) {
            editor.setModel(null);
          }
          model.dispose();
          modelsRef.current.delete(id);
          viewStatesRef.current.delete(id);
        }
      }

      const activeTab = tabs.find((t) => t.id === activeTabId);
      if (!activeTab) return;

      const currentModel = editor.getModel();
      if (currentModel) {
        for (const [id, m] of modelsRef.current.entries()) {
          if (m === currentModel && id !== activeTab.id) {
            viewStatesRef.current.set(id, editor.saveViewState());
            break;
          }
        }
      }

      let model = modelsRef.current.get(activeTab.id);
      if (!model) {
        model = monaco.editor.createModel(activeTab.sql, "sql");
        modelsRef.current.set(activeTab.id, model);
      } else if (model.getValue() !== activeTab.sql) {
        // An edit rather than setValue, which would drop the undo history
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: activeTab.sql }], () => null);
      }

      if (editor.getModel() !== model) {
        editor.setModel(model);
        const savedState = viewStatesRef.current.get(activeTab.id);
        if (savedState) {
          editor.restoreViewState(savedState);
        }
      }
      editor.layout();
    }, [tabs, activeTabId, detached]);

    // Render SQL Server error line numbers as red squiggly markers in Monaco
    useEffect(() => {
      const model = modelsRef.current.get(activeTabId);
      if (!model) return;

      const lineCount = model.getLineCount();
      const markers: monaco.editor.IMarkerData[] = errorMessages
        .filter((m) => m.severity === "error" && m.lineNumber != null && m.lineNumber > 0)
        .map((m) => {
          const ln = Math.max(1, Math.min(lineCount, m.lineNumber!));
          const lineText = model.getLineContent(ln);
          const firstNonWs = lineText.search(/\S/);
          const startColumn = firstNonWs >= 0 ? firstNonWs + 1 : 1;
          const endColumn = Math.max(startColumn + 1, lineText.length + 1);
          return {
            severity: monaco.MarkerSeverity.Error,
            message: m.text,
            startLineNumber: ln,
            startColumn,
            endLineNumber: ln,
            endColumn,
            source: "SQL Server",
          };
        });

      monaco.editor.setModelMarkers(model, "sql-engine", markers);
    }, [activeTabId, errorMessages]);

    return (
      <section className="h-full flex flex-col bg-surface-950 overflow-hidden">
        {!hideTabs && (
          <TabStrip tabs={tabs} activeTabId={activeTabId} connectionsById={connectionsById} onSelect={onSelectTab} onAdd={onAddTab} onClose={onCloseTab} />
        )}

        {/* Monaco Container */}
        <div ref={containerRef} className="flex-1 min-h-0 w-full" />
      </section>
    );
  }
);
