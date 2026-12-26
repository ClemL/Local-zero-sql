import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import type { SchemaAutocompleteSnapshot, ShownTheme } from "./types";

let initialized = false;

let currentSchemaSnapshot: SchemaAutocompleteSnapshot = {
  schemas: [],
  objects: [],
  columnsByObject: {},
};

const TSQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "INNER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "FULL OUTER JOIN",
  "CROSS APPLY",
  "OUTER APPLY",
  "GROUP BY",
  "ORDER BY",
  "HAVING",
  "TOP",
  "DISTINCT",
  "UNION ALL",
  "WITH",
  "AS",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "AND",
  "OR",
  "NOT",
  "IN",
  "EXISTS",
  "BETWEEN",
  "LIKE",
  "IS NULL",
  "IS NOT NULL",
  "OVER",
  "PARTITION BY",
  "ROW_NUMBER()",
  "RANK()",
  "DENSE_RANK()",
  "COALESCE",
  "ISNULL",
  "NULLIF",
  "CAST",
  "CONVERT",
  "TRY_CAST",
  "TRY_CONVERT",
  "GETDATE()",
  "SYSUTCDATETIME()",
  "DATEADD",
  "DATEDIFF",
  "FORMAT",
  "STRING_AGG",
  "JSON_VALUE",
  "OPENJSON",
  "COUNT(*)",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "DECLARE",
  "SET NOCOUNT ON;",
  "SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;",
  "BEGIN TRAN",
  "COMMIT TRAN",
  "ROLLBACK TRAN",
  "GO",
];

/**
 * Push freshly fetched Object Explorer schemas/tables/views/columns into Monaco's
 * offline T-SQL completion provider.
 */
export function updateSchemaAutocomplete(
  snapshot: SchemaAutocompleteSnapshot
): void {
  currentSchemaSnapshot = snapshot;
}

export function monacoThemeName(theme: ShownTheme): string {
  return `localzerosql-${theme}`;
}

export function applyMonacoTheme(theme: ShownTheme): void {
  ensureMonacoConfigured();
  monaco.editor.setTheme(monacoThemeName(theme));
}

/**
 * Configure Monaco Editor to run completely offline from the local Vite bundle.
 * Zero remote CDN scripts, zero external network fetches.
 */
export function ensureMonacoConfigured(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  (self as unknown as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };

  monaco.editor.defineTheme("localzerosql-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7dd3fc", fontStyle: "bold" },
      { token: "operator.sql", foreground: "9aa3b2" },
      { token: "string.sql", foreground: "86efac" },
      { token: "number", foreground: "e0c04a" },
      { token: "comment", foreground: "9aa3b2", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "f0abfc" },
      { token: "identifier", foreground: "e7eaf0" },
    ],
    colors: {
      "editor.background": "#101216",
      "editor.foreground": "#e7eaf0",
      "editorLineNumber.foreground": "#6c7484",
      "editorLineNumber.activeForeground": "#9aa3b2",
      "editor.lineHighlightBackground": "#181b21",
      "editor.selectionBackground": "#264f78",
      "editor.inactiveSelectionBackground": "#264f7880",
      "editorCursor.foreground": "#4d94ff",
      "editorIndentGuide.background1": "#2c313b",
      "editorIndentGuide.activeBackground1": "#424957",
      "editorWidget.background": "#181b21",
      "editorWidget.border": "#424957",
      "editorSuggestWidget.background": "#181b21",
      "editorSuggestWidget.border": "#424957",
      "editorSuggestWidget.selectedBackground": "#1f232b",
    },
  });

  monaco.editor.defineTheme("localzerosql-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "1a64d6", fontStyle: "bold" },
      { token: "operator.sql", foreground: "5a6070" },
      { token: "string.sql", foreground: "b4232c" },
      { token: "number", foreground: "0f7a3d" },
      { token: "comment", foreground: "5a6070", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "8a6400" },
      { token: "identifier", foreground: "16181d" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#16181d",
      "editorLineNumber.foreground": "#5a6070",
      "editorLineNumber.activeForeground": "#16181d",
      "editor.lineHighlightBackground": "#f0f2f5",
      "editor.selectionBackground": "#cfe0fa",
      "editor.inactiveSelectionBackground": "#e3edfb",
      "editorCursor.foreground": "#1a64d6",
      "editorIndentGuide.background1": "#d8dce3",
      "editorIndentGuide.activeBackground1": "#b8bec9",
      "editorWidget.background": "#f6f7f9",
      "editorWidget.border": "#b8bec9",
      "editorSuggestWidget.background": "#ffffff",
      "editorSuggestWidget.border": "#b8bec9",
      "editorSuggestWidget.selectedBackground": "#e3edfb",
    },
  });

  monaco.editor.defineTheme("localzerosql-oled", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "6cb6ff", fontStyle: "bold" },
      { token: "operator.sql", foreground: "8a8a8a" },
      { token: "string.sql", foreground: "4ecf82" },
      { token: "number", foreground: "e0c04a" },
      { token: "comment", foreground: "8a8a8a", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "d8a6ff" },
      { token: "identifier", foreground: "c9c9c9" },
    ],
    colors: {
      "editor.background": "#000000",
      "editor.foreground": "#c9c9c9",
      "editorLineNumber.foreground": "#666666",
      "editorLineNumber.activeForeground": "#c9c9c9",
      "editor.lineHighlightBackground": "#0d0d0d",
      "editor.selectionBackground": "#1d3a5c",
      "editor.inactiveSelectionBackground": "#1d3a5c80",
      "editorCursor.foreground": "#6cb6ff",
      "editorIndentGuide.background1": "#2a2a2a",
      "editorIndentGuide.activeBackground1": "#444444",
      "editorWidget.background": "#000000",
      "editorWidget.border": "#444444",
      "editorSuggestWidget.background": "#000000",
      "editorSuggestWidget.border": "#444444",
      "editorSuggestWidget.selectedBackground": "#0d0d0d",
    },
  });

  monaco.editor.defineTheme("localzerosql-contrast", {
    base: "hc-light",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "0037a6", fontStyle: "bold" },
      { token: "operator.sql", foreground: "000000" },
      { token: "string.sql", foreground: "8b0000" },
      { token: "number", foreground: "00561f" },
      { token: "comment", foreground: "333333", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "594200" },
      { token: "identifier", foreground: "000000" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#000000",
      "editorLineNumber.foreground": "#333333",
      "editorLineNumber.activeForeground": "#000000",
      "editor.lineHighlightBackground": "#f2f2f2",
      "editor.selectionBackground": "#b3c7ee",
      "editor.inactiveSelectionBackground": "#dfe7f7",
      "editorCursor.foreground": "#0037a6",
      "editorIndentGuide.background1": "#000000",
      "editorIndentGuide.activeBackground1": "#0037a6",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#000000",
      "editorSuggestWidget.background": "#ffffff",
      "editorSuggestWidget.border": "#000000",
      "editorSuggestWidget.selectedBackground": "#dfe7f7",
    },
  });

  // md-notebook's looks, from looks.css
  monaco.editor.defineTheme("localzerosql-terminal", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7cc4ff", fontStyle: "bold" },
      { token: "operator.sql", foreground: "8b97a8" },
      { token: "string.sql", foreground: "8ce0a6" },
      { token: "number", foreground: "e0c04a" },
      { token: "comment", foreground: "8b97a8", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "d8a6ff" },
      { token: "identifier", foreground: "d7dee8" },
    ],
    colors: {
      "editor.background": "#0f1115",
      "editor.foreground": "#d7dee8",
      "editorLineNumber.foreground": "#8b97a8",
      "editorLineNumber.activeForeground": "#d7dee8",
      "editor.lineHighlightBackground": "#1b2028",
      "editor.selectionBackground": "#24496a",
      "editor.inactiveSelectionBackground": "#24496a80",
      "editorCursor.foreground": "#7cc4ff",
      "editorIndentGuide.background1": "#2a313c",
      "editorIndentGuide.activeBackground1": "#3a4350",
      "editorWidget.background": "#161a21",
      "editorWidget.border": "#3a4350",
      "editorSuggestWidget.background": "#161a21",
      "editorSuggestWidget.border": "#3a4350",
      "editorSuggestWidget.selectedBackground": "#1d3a52",
    },
  });

  monaco.editor.defineTheme("localzerosql-paper", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "9a4a24", fontStyle: "bold" },
      { token: "operator.sql", foreground: "6c665b" },
      { token: "string.sql", foreground: "1f6a35" },
      { token: "number", foreground: "7d5a00" },
      { token: "comment", foreground: "6c665b", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "7a3e8c" },
      { token: "identifier", foreground: "2a2724" },
    ],
    colors: {
      "editor.background": "#fffdf8",
      "editor.foreground": "#2a2724",
      "editorLineNumber.foreground": "#6c665b",
      "editorLineNumber.activeForeground": "#2a2724",
      "editor.lineHighlightBackground": "#f3efe6",
      "editor.selectionBackground": "#eed8c8",
      "editor.inactiveSelectionBackground": "#eed8c880",
      "editorCursor.foreground": "#9a4a24",
      "editorIndentGuide.background1": "#e6e0d2",
      "editorIndentGuide.activeBackground1": "#d3cbb8",
      "editorWidget.background": "#fffdf8",
      "editorWidget.border": "#d3cbb8",
      "editorSuggestWidget.background": "#fffdf8",
      "editorSuggestWidget.border": "#d3cbb8",
      "editorSuggestWidget.selectedBackground": "#f3e2d6",
    },
  });

  monaco.editor.defineTheme("localzerosql-fluent", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "9a9ef7", fontStyle: "bold" },
      { token: "operator.sql", foreground: "adadad" },
      { token: "string.sql", foreground: "6ccb8a" },
      { token: "number", foreground: "e0c04a" },
      { token: "comment", foreground: "adadad", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "e5a3d8" },
      { token: "identifier", foreground: "e8e8e8" },
    ],
    colors: {
      "editor.background": "#1f1f1f",
      "editor.foreground": "#e8e8e8",
      "editorLineNumber.foreground": "#adadad",
      "editorLineNumber.activeForeground": "#e8e8e8",
      "editor.lineHighlightBackground": "#2f2f2f",
      "editor.selectionBackground": "#41437f",
      "editor.inactiveSelectionBackground": "#41437f80",
      "editorCursor.foreground": "#9a9ef7",
      "editorIndentGuide.background1": "#3a3a3a",
      "editorIndentGuide.activeBackground1": "#474747",
      "editorWidget.background": "#292929",
      "editorWidget.border": "#474747",
      "editorSuggestWidget.background": "#292929",
      "editorSuggestWidget.border": "#474747",
      "editorSuggestWidget.selectedBackground": "#35376b",
    },
  });

  // Offline schema-aware T-SQL autocomplete
  monaco.languages.registerCompletionItemProvider("sql", {
    triggerCharacters: [".", "[", " "],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const linePrefix = model
        .getLineContent(position.lineNumber)
        .slice(0, position.column - 1);

      const suggestions: monaco.languages.CompletionItem[] = [];
      const seen = new Set<string>();

      // If user typed `<schema>.`, prioritize objects inside that schema
      const schemaDotMatch = linePrefix.match(/(?:\[?([A-Za-z_][\w$]*)\]?)\.$/);
      if (schemaDotMatch) {
        const prefix = schemaDotMatch[1].toLowerCase();
        const matchingObjs = currentSchemaSnapshot.objects.filter(
          (o) => o.schema.toLowerCase() === prefix
        );
        for (const obj of matchingObjs) {
          suggestions.push({
            label: obj.name,
            kind:
              obj.objectType === "TABLE"
                ? monaco.languages.CompletionItemKind.Struct
                : obj.objectType === "VIEW"
                  ? monaco.languages.CompletionItemKind.Interface
                  : monaco.languages.CompletionItemKind.Function,
            detail: `${obj.objectType} (${obj.schema}.${obj.name})`,
            insertText: `[${obj.name}]`,
            range,
            sortText: `0_${obj.name}`,
          });
        }

        // Also check if prefix matches an object name with loaded columns (e.g. Orders.)
        for (const [objKey, cols] of Object.entries(
          currentSchemaSnapshot.columnsByObject
        )) {
          const tableName = objKey.split(".").pop()?.toLowerCase();
          if (tableName === prefix) {
            for (const col of cols) {
              suggestions.push({
                label: col.name,
                kind: monaco.languages.CompletionItemKind.Field,
                detail: `${col.dataType} (${objKey})`,
                insertText: `[${col.name}]`,
                range,
                sortText: `0_${col.name}`,
              });
            }
          }
        }

        if (suggestions.length > 0) {
          return { suggestions };
        }
      }

      // Schemas
      for (const schema of currentSchemaSnapshot.schemas) {
        const key = `schema:${schema}`;
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({
          label: schema,
          kind: monaco.languages.CompletionItemKind.Module,
          detail: "Schema",
          insertText: `[${schema}]`,
          range,
          sortText: `1_${schema}`,
        });
      }

      // Tables, Views, Procs, Functions
      for (const obj of currentSchemaSnapshot.objects) {
        const qualified = `${obj.schema}.${obj.name}`;
        if (seen.has(`obj:${qualified}`)) continue;
        seen.add(`obj:${qualified}`);
        suggestions.push({
          label: qualified,
          kind:
            obj.objectType === "TABLE"
              ? monaco.languages.CompletionItemKind.Struct
              : obj.objectType === "VIEW"
                ? monaco.languages.CompletionItemKind.Interface
                : monaco.languages.CompletionItemKind.Function,
          detail: obj.objectType,
          insertText: `[${obj.schema}].[${obj.name}]`,
          range,
          sortText: `2_${obj.name}`,
        });
      }

      // Loaded Columns
      for (const [objKey, cols] of Object.entries(
        currentSchemaSnapshot.columnsByObject
      )) {
        for (const col of cols) {
          const key = `col:${objKey}.${col.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          suggestions.push({
            label: col.name,
            kind: monaco.languages.CompletionItemKind.Field,
            detail: `${col.dataType} • ${objKey}`,
            insertText: `[${col.name}]`,
            range,
            sortText: `3_${col.name}`,
          });
        }
      }

      // T-SQL keywords & built-in functions
      for (const kw of TSQL_KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          detail: "T-SQL",
          insertText: kw,
          range,
          sortText: `4_${kw}`,
        });
      }

      return { suggestions };
    },
  });
}
