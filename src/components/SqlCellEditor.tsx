import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as monaco from "monaco-editor";
import { ensureMonacoConfigured, monacoThemeName } from "../monacoSetup";
import type { ShownTheme } from "../types";
import type { QueryEditorHandle } from "./QueryEditor";

interface SqlCellEditorProps {
  label: string;
  value: string;
  theme: ShownTheme;
  fontSize: number;
  onChange: (sql: string) => void;
  onRun: () => void;
  onEstimatedPlan: () => void;
  onFocus: () => void;
}

const MAX_HEIGHT = 420;

/** One notebook cell's SQL, as tall as its text. */
export const SqlCellEditor = forwardRef<QueryEditorHandle, SqlCellEditorProps>(function SqlCellEditor(props, ref) {
  const container = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const executionSql = () => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const selection = editor?.getSelection();
    if (!model) return latest.current.value;
    return selection && !selection.isEmpty() ? model.getValueInRange(selection) : model.getValue();
  };

  useImperativeHandle(ref, () => ({
    getExecutionSql: executionSql,
    insertAtCursor: (text) => {
      const editor = editorRef.current;
      const selection = editor?.getSelection();
      if (!editor || !selection) return;
      editor.executeEdits("schema-insert", [{ range: selection, text, forceMoveMarkers: true }]);
      editor.focus();
    },
    revealLine: (line) => {
      const editor = editorRef.current;
      const lines = editor?.getModel()?.getLineCount() ?? 1;
      editor?.setPosition({ lineNumber: Math.max(1, Math.min(lines, line)), column: 1 });
      editor?.focus();
    },
    focus: () => editorRef.current?.focus(),
  }));

  useEffect(() => {
    const box = container.current;
    if (!box) return;
    ensureMonacoConfigured();
    const { value, theme, fontSize, label } = latest.current;
    const editor = monaco.editor.create(box, {
      value,
      language: "sql",
      theme: monacoThemeName(theme),
      ariaLabel: label,
      fontSize,
      lineHeight: Math.round(fontSize * 1.54),
      fontFamily:
        "'Cascadia Code', 'Cascadia Mono', Consolas, ui-monospace, SFMono-Regular, Menlo, 'Liberation Mono', monospace",
      automaticLayout: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      lineNumbersMinChars: 3,
      folding: false,
      renderLineHighlightOnlyWhenFocus: true,
      overviewRulerLanes: 0,
      tabSize: 4,
      padding: { top: 6, bottom: 6 },
      // The wheel moves on to the page once a long cell has reached its end
      scrollbar: { alwaysConsumeMouseWheel: false },
      quickSuggestions: { other: true, comments: false, strings: false },
      fixedOverflowWidgets: true,
    });
    editorRef.current = editor;

    const fit = () => {
      box.style.height = `${Math.min(MAX_HEIGHT, Math.max(48, editor.getContentHeight()))}px`;
      editor.layout();
    };
    fit();
    const observer = new ResizeObserver(() => editor.layout());
    observer.observe(box);

    // Actions belong to one editor; the main editor's addCommand keys apply to all and still serve the rest
    const { KeyMod, KeyCode } = monaco;
    const action = (id: string, label: string, keybindings: number[], run: () => void) =>
      editor.addAction({ id, label, keybindings, run });
    const subscriptions = [
      editor.onDidContentSizeChange(fit),
      editor.onDidFocusEditorText(() => latest.current.onFocus()),
      editor.onDidChangeModelContent(() => {
        const sql = editor.getValue();
        if (sql !== latest.current.value) latest.current.onChange(sql);
      }),
      action("lzs.runCell", "Run this query", [KeyCode.F5, KeyMod.CtrlCmd | KeyCode.Enter], () => latest.current.onRun()),
      action("lzs.planCell", "Estimated plan", [KeyMod.CtrlCmd | KeyCode.KeyL], () => latest.current.onEstimatedPlan()),
    ];
    return () => {
      observer.disconnect();
      subscriptions.forEach((s) => s.dispose());
      editor.getModel()?.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    // Compared as the file has it: the editor may keep other line breaks
    if (model && model.getValue().replace(/\r\n/g, "\n") !== props.value.replace(/\r\n/g, "\n")) {
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text: props.value }], () => null);
    }
  }, [props.value]);

  useEffect(() => {
    editorRef.current?.updateOptions({ fontSize: props.fontSize, lineHeight: Math.round(props.fontSize * 1.54) });
  }, [props.fontSize]);

  return <div ref={container} className="w-full min-h-12" />;
});
