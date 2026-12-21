import { useMemo, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  FilePlus2,
  History,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { QueryHistoryEntry } from "../types";

interface HistoryDrawerProps {
  open: boolean;
  entries: QueryHistoryEntry[];
  onClose: () => void;
  onOpenInTab: (entry: QueryHistoryEntry) => void;
  onClear: () => void;
}

export function HistoryDrawer({
  open,
  entries,
  onClose,
  onOpenInTab,
  onClear,
}: HistoryDrawerProps) {
  const [filter, setFilter] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.sql.toLowerCase().includes(q) ||
        e.connectionName.toLowerCase().includes(q) ||
        e.database.toLowerCase().includes(q)
    );
  }, [entries, filter]);

  if (!open) return null;

  const handleCopy = async (entry: QueryHistoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.sql);
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard may be unavailable
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-full max-w-md bg-surface-900 border-l border-border-strong shadow-2xl flex flex-col">
      <div className="h-11 px-3.5 border-b border-border-subtle flex items-center justify-between bg-surface-850 shrink-0">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-semibold text-ink-50">
            Session Query History
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-800 text-ink-400 border border-border-subtle">
            RAM only
          </span>
        </div>
        <div className="flex items-center gap-1">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              title="Clear session history"
              className="p-1.5 rounded hover:bg-red-500/15 text-ink-400 hover:text-red-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-surface-750 text-ink-400 hover:text-ink-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-2.5 border-b border-border-subtle shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-ink-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter SQL, connection, or database..."
            className="w-full h-7 pl-8 pr-2.5 rounded bg-surface-950 border border-border-subtle focus:border-sky-500 focus:outline-none text-xs text-ink-100 placeholder:text-ink-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-400">
            {entries.length === 0
              ? "Executed queries during this session will appear here (never persisted to disk)."
              : "No matching history entries."}
          </div>
        ) : (
          filtered.map((entry) => {
            const statusClass =
              entry.status === "ok"
                ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                : entry.status === "error"
                  ? "text-red-300 bg-red-500/10 border-red-500/30"
                  : "text-amber-300 bg-amber-500/10 border-amber-500/30";
            const envDot =
              entry.environment === "prod"
                ? "bg-red-500"
                : entry.environment === "staging"
                  ? "bg-amber-400"
                  : "bg-emerald-400";

            return (
              <div
                key={entry.id}
                className="rounded bg-surface-950 border border-border-subtle hover:border-border-strong p-2.5 space-y-2 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${envDot}`} />
                    <span className="font-medium text-ink-100 truncate">
                      {entry.connectionName}
                    </span>
                    {entry.database && (
                      <span className="font-mono text-[10px] text-sky-400 truncate">
                        /{entry.database}
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase border shrink-0 ${statusClass}`}
                  >
                    {entry.status}
                  </span>
                </div>

                <pre className="text-[11px] font-mono text-ink-200 bg-surface-900/80 rounded p-2 max-h-24 overflow-hidden whitespace-pre-wrap break-all">
                  {entry.sql.trim()}
                </pre>

                <div className="flex items-center justify-between text-[10px] text-ink-400">
                  <span className="inline-flex items-center gap-2 font-mono">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {entry.elapsedMs} ms
                    </span>
                    <span>• {entry.rowCount.toLocaleString()} rows</span>
                    <span>• {entry.timestamp}</span>
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy(entry)}
                      className="px-1.5 py-0.5 rounded hover:bg-surface-800 text-ink-300 hover:text-ink-100 inline-flex items-center gap-1"
                    >
                      {copiedId === entry.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInTab(entry)}
                      className="px-1.5 py-0.5 rounded bg-surface-800 hover:bg-sky-600 text-ink-200 hover:text-white inline-flex items-center gap-1 transition-colors"
                    >
                      <FilePlus2 className="w-3 h-3" />
                      Open
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
