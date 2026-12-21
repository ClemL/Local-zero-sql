import { useEffect, useMemo, useRef, useState } from "react";
import { Command, FilePlus2, CornerDownLeft, Search, X } from "lucide-react";

export interface DbaSnippet {
  id: string;
  title: string;
  category: "Performance" | "Blocking" | "Storage" | "Indexes" | "Sessions";
  description: string;
  sql: string;
}

export const DBA_SNIPPETS: DbaSnippet[] = [
  {
    id: "active-requests",
    title: "Active Queries (dm_exec_requests)",
    category: "Performance",
    description: "Currently executing requests with CPU, reads, wait type, and SQL text.",
    sql: `-- Currently executing user requests
SELECT
    r.session_id,
    r.blocking_session_id,
    r.status,
    r.wait_type,
    r.wait_time AS wait_ms,
    r.cpu_time AS cpu_ms,
    r.total_elapsed_time AS elapsed_ms,
    r.logical_reads,
    DB_NAME(r.database_id) AS database_name,
    s.login_name,
    s.host_name,
    s.program_name,
    SUBSTRING(
        t.text,
        (r.statement_start_offset / 2) + 1,
        ((CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(t.text) ELSE r.statement_end_offset END - r.statement_start_offset) / 2) + 1
    ) AS current_statement
FROM sys.dm_exec_requests r
INNER JOIN sys.dm_exec_sessions s ON s.session_id = r.session_id
CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t
WHERE r.session_id <> @@SPID
  AND s.is_user_process = 1
ORDER BY r.total_elapsed_time DESC;
`,
  },
  {
    id: "blocking-tree",
    title: "Blocking Chains & Head Blockers",
    category: "Blocking",
    description: "Identify head blockers and blocked sessions with wait resources.",
    sql: `-- Head blockers and blocked sessions
SELECT
    s.session_id,
    r.blocking_session_id,
    CASE WHEN r.blocking_session_id = 0 OR r.blocking_session_id IS NULL THEN 'HEAD BLOCKER' ELSE 'BLOCKED' END AS role,
    s.status,
    r.wait_type,
    r.wait_time AS wait_ms,
    r.wait_resource,
    s.open_transaction_count,
    s.login_name,
    s.host_name,
    s.program_name,
    t.text AS sql_text
FROM sys.dm_exec_sessions s
LEFT JOIN sys.dm_exec_requests r ON r.session_id = s.session_id
OUTER APPLY sys.dm_exec_sql_text(ISNULL(r.sql_handle, (SELECT most_recent_sql_handle FROM sys.dm_exec_connections c WHERE c.session_id = s.session_id))) t
WHERE s.session_id IN (SELECT blocking_session_id FROM sys.dm_exec_requests WHERE blocking_session_id > 0)
   OR r.blocking_session_id > 0
ORDER BY r.blocking_session_id, s.session_id;
`,
  },
  {
    id: "top-tables-size",
    title: "Top 30 Tables by Size & Row Count",
    category: "Storage",
    description: "Fast partition-metadata report of largest user tables (MB + row count).",
    sql: `-- Top 30 user tables by reserved space (metadata only, zero table scan)
SELECT TOP (30)
    s.name AS schema_name,
    t.name AS table_name,
    SUM(CASE WHEN p.index_id IN (0, 1) THEN p.row_count ELSE 0 END) AS approx_rows,
    CAST(SUM(p.reserved_page_count) * 8.0 / 1024.0 AS DECIMAL(12, 2)) AS reserved_mb,
    CAST(SUM(p.used_page_count) * 8.0 / 1024.0 AS DECIMAL(12, 2)) AS used_mb,
    CAST(SUM(p.in_row_data_page_count) * 8.0 / 1024.0 AS DECIMAL(12, 2)) AS data_mb
FROM sys.tables t
INNER JOIN sys.schemas s ON s.schema_id = t.schema_id
INNER JOIN sys.dm_db_partition_stats p ON p.object_id = t.object_id
WHERE t.is_ms_shipped = 0
GROUP BY s.name, t.name
ORDER BY reserved_mb DESC;
`,
  },
  {
    id: "missing-indexes",
    title: "Missing Index Recommendations (DMV)",
    category: "Indexes",
    description: "Top high-impact missing indexes suggested by the SQL Server query optimizer.",
    sql: `-- Top 25 missing index suggestions ranked by estimated impact
SELECT TOP (25)
    CAST(migs.avg_total_user_cost * migs.avg_user_impact * (migs.user_seeks + migs.user_scans) AS BIGINT) AS impact_score,
    migs.user_seeks,
    migs.user_scans,
    CAST(migs.avg_user_impact AS DECIMAL(5, 2)) AS avg_impact_pct,
    mid.statement AS table_name,
    mid.equality_columns,
    mid.inequality_columns,
    mid.included_columns
FROM sys.dm_db_missing_index_group_stats migs
INNER JOIN sys.dm_db_missing_index_groups mig ON mig.index_group_handle = migs.group_handle
INNER JOIN sys.dm_db_missing_index_details mid ON mid.index_handle = mig.index_handle
WHERE mid.database_id = DB_ID()
ORDER BY impact_score DESC;
`,
  },
  {
    id: "index-fragmentation",
    title: "Index Fragmentation (SAMPLED)",
    category: "Indexes",
    description: "Find fragmented indexes (>10% fragmentation and >1,000 pages).",
    sql: `-- Fragmented indexes (SAMPLED mode for fast execution)
SELECT
    OBJECT_SCHEMA_NAME(ips.object_id) AS schema_name,
    OBJECT_NAME(ips.object_id) AS table_name,
    i.name AS index_name,
    ips.index_type_desc,
    CAST(ips.avg_fragmentation_in_percent AS DECIMAL(5, 2)) AS frag_pct,
    ips.page_count
FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, NULL, NULL, 'SAMPLED') ips
INNER JOIN sys.indexes i ON i.object_id = ips.object_id AND i.index_id = ips.index_id
WHERE ips.page_count >= 1000
  AND ips.avg_fragmentation_in_percent >= 10.0
  AND i.name IS NOT NULL
ORDER BY ips.avg_fragmentation_in_percent DESC;
`,
  },
  {
    id: "expensive-queries",
    title: "Top 20 Cached Queries by Total CPU",
    category: "Performance",
    description: "Most CPU-intensive cached query plans from dm_exec_query_stats.",
    sql: `-- Top 20 cached queries by total worker (CPU) time
SELECT TOP (20)
    qs.execution_count,
    qs.total_worker_time / 1000 AS total_cpu_ms,
    (qs.total_worker_time / NULLIF(qs.execution_count, 0)) / 1000 AS avg_cpu_ms,
    qs.total_logical_reads,
    qs.total_logical_reads / NULLIF(qs.execution_count, 0) AS avg_logical_reads,
    qs.last_execution_time,
    SUBSTRING(
        st.text,
        (qs.statement_start_offset / 2) + 1,
        ((CASE qs.statement_end_offset WHEN -1 THEN DATALENGTH(st.text) ELSE qs.statement_end_offset END - qs.statement_start_offset) / 2) + 1
    ) AS query_text
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
ORDER BY qs.total_worker_time DESC;
`,
  },
  {
    id: "open-transactions",
    title: "Open User Transactions",
    category: "Sessions",
    description: "Inspect sleeping or active sessions holding open transactions.",
    sql: `-- Sessions currently holding open transactions
SELECT
    s.session_id,
    s.login_name,
    s.host_name,
    s.program_name,
    s.status,
    s.open_transaction_count,
    at.transaction_begin_time,
    DATEDIFF(SECOND, at.transaction_begin_time, GETDATE()) AS open_seconds,
    s.last_request_end_time
FROM sys.dm_exec_sessions s
INNER JOIN sys.dm_tran_session_transactions st ON st.session_id = s.session_id
INNER JOIN sys.dm_tran_active_transactions at ON at.transaction_id = st.transaction_id
WHERE s.is_user_process = 1
ORDER BY at.transaction_begin_time ASC;
`,
  },
  {
    id: "safe-tran-template",
    title: "Safe Explicit Transaction Template",
    category: "Sessions",
    description: "BEGIN TRAN / TRY-CATCH / ROLLBACK scaffold for Pinned Session testing.",
    sql: `BEGIN TRY
    BEGIN TRANSACTION;

    -- Inspect impact before committing (enable Pinned Session to test across runs)
    -- UPDATE dbo.YourTable SET ... WHERE Id = ...;

    SELECT @@TRANCOUNT AS OpenTranCount;

    -- Change to COMMIT TRANSACTION once verified:
    ROLLBACK TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
`,
  },
];

interface SnippetPaletteProps {
  open: boolean;
  onClose: () => void;
  onInsertAtCursor: (sql: string) => void;
  onOpenInNewTab: (title: string, sql: string) => void;
}

export function SnippetPalette({
  open,
  onClose,
  onInsertAtCursor,
  onOpenInNewTab,
}: SnippetPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DBA_SNIPPETS;
    return DBA_SNIPPETS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const activeSnippet = filtered[selectedIndex] ?? filtered[0] ?? null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && activeSnippet) {
      e.preventDefault();
      if (e.shiftKey) {
        onInsertAtCursor(activeSnippet.sql);
      } else {
        onOpenInNewTab(activeSnippet.title, activeSnippet.sql);
      }
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-black/65 backdrop-blur-[2px] p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="DBA Snippet Palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-2xl rounded-lg bg-surface-900 border border-border-strong shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Search Input */}
        <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center gap-2.5 bg-surface-850">
          <Search className="w-4 h-4 text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search built-in SQL Server / Azure SQL DBA snippets..."
            className="flex-1 bg-transparent text-xs text-ink-50 placeholder:text-ink-400 focus:outline-none"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-800 text-ink-400 border border-border-subtle">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-750 text-ink-400 hover:text-ink-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Snippet List */}
        <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-400">
              No matching snippets.
            </div>
          ) : (
            filtered.map((snip, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={snip.id}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onOpenInNewTab(snip.title, snip.sql);
                    onClose();
                  }}
                  className={`px-3 py-2 rounded cursor-pointer flex items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? "bg-sky-500/15 text-ink-50"
                      : "hover:bg-surface-850 text-ink-200"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium truncate">
                        {snip.title}
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-surface-800 border border-border-subtle text-[10px] text-ink-400 shrink-0">
                        {snip.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-400 truncate mt-0.5">
                      {snip.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInsertAtCursor(snip.sql);
                        onClose();
                      }}
                      title="Insert into active tab (Shift+Enter)"
                      className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-750 border border-border-subtle text-[10.5px] text-ink-200 inline-flex items-center gap-1"
                    >
                      <CornerDownLeft className="w-3 h-3" />
                      Insert
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInNewTab(snip.title, snip.sql);
                        onClose();
                      }}
                      title="Open in new tab (Enter)"
                      className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] inline-flex items-center gap-1"
                    >
                      <FilePlus2 className="w-3 h-3" />
                      New Tab
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hint */}
        <div className="px-3.5 py-2 bg-surface-850 border-t border-border-subtle flex items-center justify-between text-[10.5px] text-ink-400">
          <span className="inline-flex items-center gap-1.5">
            <Command className="w-3 h-3 text-sky-400" />
            Built-in offline DBA snippets (zero telemetry / zero egress)
          </span>
          <span className="font-mono">
            Enter: New Tab • Shift+Enter: Insert
          </span>
        </div>
      </div>
    </div>
  );
}
