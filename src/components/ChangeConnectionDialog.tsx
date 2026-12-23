import type { SavedConnectionSummary } from "../types";
import { Dialog } from "./Dialog";

interface ChangeConnectionDialogProps {
  connections: SavedConnectionSummary[];
  currentId: string | null;
  onSelect: (id: string) => void;
  onNewConnection: () => void;
  onClose: () => void;
}

const ENVIRONMENT_COLOR = {
  prod: "text-red-300",
  staging: "text-amber-300",
  dev: "text-emerald-300",
};

/** Picks the saved connection the current tab uses. Arrow keys move, Enter connects. */
export function ChangeConnectionDialog({
  connections,
  currentId,
  onSelect,
  onNewConnection,
  onClose,
}: ChangeConnectionDialogProps) {
  const focusId = connections.some((c) => c.id === currentId) ? currentId : connections[0]?.id;

  return (
    <Dialog title="Change Connection" onClose={onClose}>
      <div
        className="p-2 max-h-80 overflow-y-auto"
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const next =
            e.key === "ArrowDown"
              ? document.activeElement?.nextElementSibling
              : document.activeElement?.previousElementSibling;
          if (next instanceof HTMLElement) next.focus();
        }}
      >
        {connections.map((conn) => (
          <button
            key={conn.id}
            type="button"
            data-autofocus={conn.id === focusId ? "" : undefined}
            aria-current={conn.id === currentId}
            onClick={() => onSelect(conn.id)}
            className="w-full px-3 py-2 rounded text-left text-xs hover:bg-surface-800 focus:bg-sky-500/15 focus:outline-none"
          >
            <span className="flex items-center gap-2 text-ink-100 font-medium">
              <span className="truncate">{conn.name}</span>
              <span
                className={`text-[10px] font-semibold uppercase ${ENVIRONMENT_COLOR[conn.environment]}`}
              >
                {conn.environment}
              </span>
              {conn.id === currentId && (
                <span className="ml-auto text-[10px] text-ink-400 font-normal">current</span>
              )}
            </span>
            <span className="block truncate font-mono text-[11px] text-ink-400">
              {conn.dataSource}
              {conn.initialCatalog ? ` / ${conn.initialCatalog}` : ""}
            </span>
          </button>
        ))}
      </div>
      <div className="px-4 py-2.5 border-t border-border-subtle">
        <button
          type="button"
          onClick={onNewConnection}
          className="text-xs text-sky-300 hover:text-sky-200"
        >
          New connection...
        </button>
      </div>
    </Dialog>
  );
}
