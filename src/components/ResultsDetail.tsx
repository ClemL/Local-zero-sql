import { Check, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import { defaultFormatFor, formatCell, isDefaultFormat, type ColumnFormat } from "../lib/cellFormat";
import { formatRowsAsTsvWithHeaders, type CellValue } from "../lib/export";
import type { ResultColumn } from "../types";
import { FormatOptions } from "./ColumnFormatPopover";

export interface ColumnAggregates {
  colName: string;
  scopeLabel: string;
  count: number;
  nonNull: number;
  distinct: number;
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
}

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

/** Statistics and display format of the selected column, beside the grid. */
export function ColumnDetail({
  column,
  stats,
  format,
  onFormatChange,
}: {
  column: ResultColumn;
  stats: ColumnAggregates;
  format: ColumnFormat | null;
  onFormatChange: (format: ColumnFormat) => void;
}) {
  const facts: [string, number | null][] = [
    ["Sum", stats.sum],
    ["Average", stats.avg],
    ["Minimum", stats.min],
    ["Maximum", stats.max],
    ["Distinct", stats.distinct],
    ["NULL", stats.count - stats.nonNull],
    ["Rows", stats.count],
  ];
  return (
    <aside
      aria-label="Selected column"
      className="w-60 shrink-0 overflow-y-auto p-3 space-y-3 bg-surface-900 border-l border-border-subtle text-xs text-ink-100"
    >
      <div>
        <h3 className="font-semibold text-sm break-words">{column.name || "(no column name)"}</h3>
        <p className="font-mono text-[11px] text-ink-400">
          {column.dataTypeName}
          {stats.scopeLabel !== "column" && `, ${stats.scopeLabel}`}
        </p>
      </div>
      <dl>
        {facts.map(
          ([name, value]) =>
            value !== null && (
              <div key={name} className="flex justify-between gap-3 py-1 border-b border-border-subtle">
                <dt className="text-ink-300">{name}</dt>
                <dd className="font-mono text-right break-all">{number(value)}</dd>
              </div>
            )
        )}
      </dl>
      {format && (
        <div role="group" aria-label="Show as" className="-mx-2.5">
          <div className="px-2.5 pb-1 flex justify-between text-[11px] font-semibold text-ink-300">
            Show as
            {!isDefaultFormat(format) && (
              <button
                type="button"
                className="text-sky-300 hover:text-sky-200"
                onClick={() => onFormatChange(defaultFormatFor(column.dataTypeName) ?? format)}
              >
                Reset
              </button>
            )}
          </div>
          <FormatOptions dataTypeName={column.dataTypeName} format={format} onChange={onFormatChange} />
          <p className="px-2.5 pt-1.5 text-[11px] text-ink-400">Formats change the display only.</p>
        </div>
      )}
    </aside>
  );
}

/** Every column of one row, below a grid too narrow to show them. */
export function RecordDetail({
  columns,
  formats,
  rows,
  index,
  onIndexChange,
  onInspect,
}: {
  columns: ResultColumn[];
  formats: (ColumnFormat | null)[];
  rows: CellValue[][];
  index: number;
  onIndexChange: (index: number) => void;
  onInspect: (column: number) => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const row = rows[index];
  if (!row) return null;

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500);
    } catch {
      // Clipboard may be restricted
    }
  };
  const step = "h-6 w-6 inline-flex items-center justify-center rounded border border-border-subtle bg-surface-850 hover:bg-surface-750 disabled:opacity-40";

  return (
    <section
      aria-label="Selected row"
      className="h-[45%] shrink-0 flex flex-col bg-surface-900 border-t border-border-strong text-xs text-ink-100"
    >
      <div className="px-2 py-1 flex items-center gap-1.5 border-b border-border-subtle">
        <span className="flex-1 min-w-0 truncate font-semibold">
          Row {(index + 1).toLocaleString()} of {rows.length.toLocaleString()}, every column
        </span>
        <button type="button" className={step} aria-label="Previous row" disabled={index === 0} onClick={() => onIndexChange(index - 1)}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button type="button" className={step} aria-label="Next row" disabled={index >= rows.length - 1} onClick={() => onIndexChange(index + 1)}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          className="h-6 px-2 rounded border border-border-subtle bg-surface-850 hover:bg-surface-750"
          onClick={() => void copy("row", formatRowsAsTsvWithHeaders(columns, [row]))}
        >
          {copied === "row" ? "Copied" : "Copy row"}
        </button>
      </div>
      <dl className="flex-1 overflow-y-auto">
        {columns.map((col, i) => (
          <div key={i} className="flex items-center gap-2 px-2 py-1 border-b border-border-subtle/60">
            <dt className="w-[34%] shrink-0 truncate text-ink-300" title={`${col.name} (${col.dataTypeName})`}>
              {col.name || "(no column name)"}
            </dt>
            <dd className="flex-1 min-w-0 flex items-center gap-1.5">
              <button
                type="button"
                title="Show the whole value"
                onClick={() => onInspect(i)}
                className="flex-1 min-w-0 truncate text-left font-mono hover:underline"
              >
                {row[i] === null ? <span className="italic text-ink-400">NULL</span> : formatCell(row[i], formats[i])}
              </button>
              <button
                type="button"
                aria-label={`Copy ${col.name}`}
                title="Copy this value"
                onClick={() => void copy(`c${i}`, row[i] === null ? "NULL" : String(row[i]))}
                className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded text-ink-300 hover:text-ink-50 hover:bg-surface-800"
              >
                {copied === `c${i}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
