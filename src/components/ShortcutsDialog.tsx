import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { STANDARD, allKeysLabel, shortcutGroups, type ShortcutItem } from "../lib/hotkeys";

interface ShortcutsDialogProps {
  items: readonly ShortcutItem[];
  onClose: () => void;
}

/**
 * Keyboard shortcuts modal listing every LocalZeroSQL shortcut by section.
 * Opened via Display settings, ? or F1; Escape, × or backdrop click closes it and restores focus.
 */
export function ShortcutsDialog({ items, onClose }: ShortcutsDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, []);

  const sections = shortcutGroups([
    { group: "Everywhere", label: "Command palette", hotkey: "Ctrl+K, Ctrl+Shift+P or / (Ctrl+Shift+P in the editor)" },
    { group: "Everywhere", label: "Keyboard shortcuts (this list)", hotkey: allKeysLabel(STANDARD.help.keys) },
    { group: "Everywhere", label: "Close a dialog or menu", hotkey: "Esc" },
    ...items,
  ]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lzs-shortcuts-title"
        className="w-full max-w-lg rounded-lg bg-surface-900 border border-border-strong shadow-2xl overflow-hidden focus:outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between bg-surface-850">
          <h2 id="lzs-shortcuts-title" className="text-sm font-semibold text-ink-50">
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            className="p-1 rounded hover:bg-surface-750 text-ink-400 hover:text-ink-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="lzs-shortcuts-body">
          <p className="lzs-muted">
            Single keys act when the cursor is not in a text box or the editor; keys with Ctrl, and F1, work anywhere.
            ⌘ works as Ctrl.
          </p>
          {sections.map((section) => (
            <section key={section.group} aria-label={section.group}>
              <h3>{section.group}</h3>
              <dl>
                {section.items.map((item) => (
                  <div key={`${item.group}:${item.label}`}>
                    <dt>{item.label}</dt>
                    <dd>
                      <kbd >{item.hotkey}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <div className="lzs-display-footer">
          <button type="button" className="lzs-btn lzs-btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
