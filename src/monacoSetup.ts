import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import type { SchemaAutocompleteSnapshot } from "./types";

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

export function applyMonacoTheme(theme: "dark" | "light"): void {
  ensureMonacoConfigured();
  monaco.editor.setTheme(
    theme === "light" ? "localzerosql-light" : "localzerosql-dark"
  );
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
      { token: "operator.sql", foreground: "94a3b8" },
      { token: "string.sql", foreground: "86efac" },
      { token: "number", foreground: "fcd34d" },
      { token: "comment", foreground: "64748b", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "f0abfc" },
      { token: "identifier", foreground: "e2e8f0" },
    ],
    colors: {
      "editor.background": "#0c0f14",
      "editor.foreground": "#e2e8f0",
      "editorLineNumber.foreground": "#475569",
      "editorLineNumber.activeForeground": "#94a3b8",
      "editor.lineHighlightBackground": "#161c26",
      "editor.selectionBackground": "#0284c755",
      "editor.inactiveSelectionBackground": "#0284c72b",
      "editorCursor.foreground": "#38bdf8",
      "editorIndentGuide.background1": "#1e293b",
      "editorIndentGuide.activeBackground1": "#334155",
      "editorWidget.background": "#161c26",
      "editorWidget.border": "#334155",
      "editorSuggestWidget.background": "#11161e",
      "editorSuggestWidget.border": "#334155",
      "editorSuggestWidget.selectedBackground": "#1e293b",
    },
  });

  monaco.editor.defineTheme("localzerosql-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "0369a1", fontStyle: "bold" },
      { token: "operator.sql", foreground: "475569" },
      { token: "string.sql", foreground: "b91c1c" },
      { token: "number", foreground: "047857" },
      { token: "comment", foreground: "64748b", fontStyle: "italic" },
      { token: "predefined.sql", foreground: "0f766e" },
      { token: "identifier", foreground: "0f172a" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#0f172a",
      "editorLineNumber.foreground": "#94a3b8",
      "editorLineNumber.activeForeground": "#334155",
      "editor.lineHighlightBackground": "#f1f5f9",
      "editor.selectionBackground": "#0284c733",
      "editor.inactiveSelectionBackground": "#0284c71a",
      "editorCursor.foreground": "#0284c7",
      "editorIndentGuide.background1": "#e2e8f0",
      "editorIndentGuide.activeBackground1": "#cbd5e1",
      "editorWidget.background": "#f8fafc",
      "editorWidget.border": "#cbd5e1",
      "editorSuggestWidget.background": "#ffffff",
      "editorSuggestWidget.border": "#cbd5e1",
      "editorSuggestWidget.selectedBackground": "#e2e8f0",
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
