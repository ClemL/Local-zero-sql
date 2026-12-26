import { ChevronRight } from "lucide-react";
import { firstSqlLine } from "../lib/layout";

/** The query as one line above its results, for the layouts that put the editor away. */
export function QuerySummary({ sql, note, onEdit }: { sql: string; note: string; onEdit: () => void }) {
  const lines = sql.trimEnd().split("\n").length;
  return (
    <div className="min-h-9 px-2 flex items-center gap-2 bg-surface-900 border-b border-border-subtle text-xs shrink-0">
      <button
        type="button"
        onClick={onEdit}
        title="Show the query again"
        className="flex-1 min-w-0 h-7 px-1 flex items-center gap-1.5 text-left rounded hover:bg-surface-850"
      >
        <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
        <span className="font-mono text-ink-100 truncate">{firstSqlLine(sql) || "(empty query)"}</span>
      </button>
      <span className="hidden sm:inline text-[11px] text-ink-400 whitespace-nowrap">
        {lines} {lines === 1 ? "line" : "lines"}
        {note && `, ${note}`}
      </span>
      <button
        type="button"
        onClick={onEdit}
        className="h-6 px-2 rounded bg-surface-850 hover:bg-surface-750 border border-border-strong text-[11px] text-ink-100 whitespace-nowrap"
      >
        Edit query
      </button>
    </div>
  );
}
