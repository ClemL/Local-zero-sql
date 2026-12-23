import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { ResultColumn, ResultSetPayload } from "../types";
import { isTauriRuntime } from "./ipc";

export type CellValue = string | number | boolean | null;

function escapeCsvCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeResultSetToCsv(resultSet: ResultSetPayload): string {
  const header = resultSet.columns.map((c) => escapeCsvCell(c.name)).join(",");
  const lines = new Array<string>(resultSet.rows.length + 1);
  lines[0] = header;

  for (let r = 0; r < resultSet.rows.length; r++) {
    const row = resultSet.rows[r];
    lines[r + 1] = row.map((cell) => escapeCsvCell(cell)).join(",");
  }

  // UTF-8 BOM helps Excel on Windows open UTF-8 CSVs cleanly without mojibake
  return "\uFEFF" + lines.join("\r\n");
}

export function serializeResultSetToJson(resultSet: ResultSetPayload): string {
  const colNames = resultSet.columns.map((c, idx) => {
    const base = c.name || `column_${idx + 1}`;
    const prior = resultSet.columns
      .slice(0, idx)
      .filter((x) => x.name === c.name).length;
    return prior > 0 ? `${base}_${prior + 1}` : base;
  });

  const objects = resultSet.rows.map((row) => {
    const record: Record<string, CellValue> = {};
    for (let i = 0; i < colNames.length; i++) {
      record[colNames[i]] = row[i] ?? null;
    }
    return record;
  });

  return JSON.stringify(objects, null, 2);
}

/**
 * Format rows as Tab-Separated Values with column headers (paste-ready for Excel/Sheets/SSMS).
 */
export function formatRowsAsTsvWithHeaders(
  columns: ResultColumn[],
  rows: CellValue[][]
): string {
  const cleanCell = (v: CellValue | undefined) => {
    if (v === null || v === undefined) return "NULL";
    return String(v).replace(/\t/g, " ").replace(/\r?\n/g, " ");
  };

  const header = columns.map((c) => cleanCell(c.name)).join("\t");
  const body = rows.map((row) => row.map(cleanCell).join("\t"));
  return [header, ...body].join("\r\n");
}

/**
 * Format cells as comma-separated lines for the clipboard. Values containing a comma, quote or line break
 * are quoted so columns stay aligned; a single value is copied exactly as it is.
 */
export function formatCellsAsCsv(rows: CellValue[][], headers?: string[]): string {
  const text = (v: CellValue | undefined) => (v === null || v === undefined ? "NULL" : String(v));
  if (!headers && rows.length === 1 && rows[0].length === 1) {
    return text(rows[0][0]);
  }
  const lines: string[][] = rows.map((row) => row.map(text));
  if (headers) lines.unshift(headers);
  return lines.map((line) => line.map(escapeCsvCell).join(",")).join("\r\n");
}

/**
 * Format rows as a GitHub-Flavored Markdown table.
 */
export function formatRowsAsMarkdown(
  columns: ResultColumn[],
  rows: CellValue[][]
): string {
  const esc = (v: CellValue | undefined) => {
    if (v === null || v === undefined) return "*NULL*";
    return String(v).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  };

  const header = `| ${columns.map((c) => esc(c.name)).join(" | ")} |`;
  const sep = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(esc).join(" | ")} |`);
  return [header, sep, ...body].join("\n");
}

/**
 * Format values from a single column as a deduplicated T-SQL IN (...) list.
 */
export function formatColumnAsSqlInList(
  rows: CellValue[][],
  colIndex: number,
  dataTypeName: string
): string {
  const lower = dataTypeName.toLowerCase();
  const isNumericType =
    lower === "int" ||
    lower === "bigint" ||
    lower === "smallint" ||
    lower === "tinyint" ||
    lower === "decimal" ||
    lower === "numeric" ||
    lower === "float" ||
    lower === "real" ||
    lower === "money" ||
    lower === "smallmoney" ||
    lower === "bit";

  const seen = new Set<string>();
  const formatted: string[] = [];

  for (const row of rows) {
    const val = row[colIndex];
    if (val === null || val === undefined) continue;
    const key = String(val);
    if (seen.has(key)) continue;
    seen.add(key);

    if (isNumericType && typeof val === "number") {
      formatted.push(String(val));
    } else if (isNumericType && typeof val === "boolean") {
      formatted.push(val ? "1" : "0");
    } else if (isNumericType && /^-?\d+(\.\d+)?$/.test(key)) {
      formatted.push(key);
    } else {
      formatted.push(`'${key.replace(/'/g, "''")}'`);
    }
  }

  return `IN (${formatted.join(", ")})`;
}

/**
 * Detect & pretty-print JSON or XML strings locally (zero external parsers).
 */
export function detectAndPrettyPrint(
  value: CellValue
): { kind: "json" | "xml" | "text"; formatted: string } {
  if (value === null || value === undefined) {
    return { kind: "text", formatted: "NULL" };
  }

  const raw = String(value);
  const trimmed = raw.trim();

  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return { kind: "json", formatted: JSON.stringify(parsed, null, 2) };
    } catch {
      // Not valid JSON
    }
  }

  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    return { kind: "xml", formatted: prettyPrintXml(trimmed) };
  }

  return { kind: "text", formatted: raw };
}

export function prettyPrintXml(xml: string): string {
  try {
    const normalized = xml.replace(/>\s*</g, ">\n<");
    const lines = normalized.split("\n");
    let indent = 0;
    const out: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      const isClosing = /^<\/[^>]+>$/.test(line);
      const isSelfClosing = /\/>$/.test(line) || /^<\?.*\?>$/.test(line) || /^<!/.test(line);
      const isOpeningAndClosing = /^<[^/][^>]*>.*<\/[^>]+>$/.test(line);

      if (isClosing) {
        indent = Math.max(0, indent - 1);
      }

      out.push(`${"  ".repeat(indent)}${line}`);

      if (!isClosing && !isSelfClosing && !isOpeningAndClosing && /^<[^!?/]/.test(line)) {
        indent++;
      }
    }

    return out.join("\n");
  } catch {
    return xml;
  }
}

export async function exportResultSetToDisk(
  resultSet: ResultSetPayload,
  format: "csv" | "json",
  defaultFileName = `result_${resultSet.resultSetIndex + 1}`
): Promise<{ saved: boolean; path?: string }> {
  const ext = format === "csv" ? "csv" : "json";
  const content =
    format === "csv"
      ? serializeResultSetToCsv(resultSet)
      : serializeResultSetToJson(resultSet);

  return saveTextFileWithDialog({
    title: `Export Result Set as ${ext.toUpperCase()}`,
    defaultPath: `${defaultFileName}.${ext}`,
    filterName: format === "csv" ? "CSV (Comma-Separated Values)" : "JSON",
    extensions: [ext],
    content,
  });
}

export async function exportSqlPlanToDisk(
  planXml: string,
  defaultFileName = "estimated_plan"
): Promise<{ saved: boolean; path?: string }> {
  return saveTextFileWithDialog({
    title: "Save Estimated Execution Plan (.sqlplan)",
    defaultPath: `${defaultFileName}.sqlplan`,
    filterName: "SQL Server Execution Plan",
    extensions: ["sqlplan", "xml"],
    content: planXml,
  });
}

export async function pickStreamingExportPath(
  format: "csv" | "json",
  defaultFileName = "query_export"
): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Direct sidecar streaming export requires the Tauri desktop host."
    );
  }
  const ext = format === "csv" ? "csv" : "json";
  const targetPath = await save({
    title: `Stream Query Results Directly to ${ext.toUpperCase()}`,
    defaultPath: `${defaultFileName}.${ext}`,
    filters: [
      {
        name: format === "csv" ? "CSV (Comma-Separated Values)" : "JSON",
        extensions: [ext],
      },
    ],
  });
  return targetPath || null;
}

export async function openSqlScriptFromDisk(): Promise<{
  opened: boolean;
  path?: string;
  name?: string;
  content?: string;
}> {
  if (isTauriRuntime()) {
    const selected = await open({
      title: "Open T-SQL Script",
      multiple: false,
      directory: false,
      filters: [
        { name: "SQL Scripts", extensions: ["sql", "txt"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (!selected || Array.isArray(selected)) {
      return { opened: false };
    }

    const content = await readTextFile(selected);
    const name = selected.split(/[/\\]/).pop() || "script.sql";
    return { opened: true, path: selected, name, content };
  }

  // Purely local file input fallback when running in browser preview
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".sql,.txt";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ opened: false });
        return;
      }
      const content = await file.text();
      resolve({ opened: true, path: file.name, name: file.name, content });
    };
    input.click();
  });
}

export async function saveSqlScriptToDisk(
  sql: string,
  existingPath: string | null,
  defaultFileName = "query.sql",
  askWhere = false
): Promise<{ saved: boolean; path?: string; name?: string }> {
  if (isTauriRuntime() && existingPath && !askWhere) {
    await writeTextFile(existingPath, sql);
    const name = existingPath.split(/[/\\]/).pop() || defaultFileName;
    return { saved: true, path: existingPath, name };
  }

  const res = await saveTextFileWithDialog({
    title: "Save T-SQL Script",
    defaultPath: existingPath || defaultFileName,
    filterName: "SQL Script",
    extensions: ["sql"],
    content: sql,
  });
  if (!res.saved || !res.path) {
    return { saved: false };
  }
  const name = res.path.split(/[/\\]/).pop() || defaultFileName;
  return { saved: true, path: res.path, name };
}

async function saveTextFileWithDialog(opts: {
  title: string;
  defaultPath: string;
  filterName: string;
  extensions: string[];
  content: string;
}): Promise<{ saved: boolean; path?: string }> {
  if (isTauriRuntime()) {
    const targetPath = await save({
      title: opts.title,
      defaultPath: opts.defaultPath,
      filters: [{ name: opts.filterName, extensions: opts.extensions }],
    });

    if (!targetPath) {
      return { saved: false };
    }

    await writeTextFile(targetPath, opts.content);
    return { saved: true, path: targetPath };
  }

  const blob = new Blob([opts.content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = opts.defaultPath;
  a.click();
  URL.revokeObjectURL(url);
  return { saved: true, path: opts.defaultPath };
}
