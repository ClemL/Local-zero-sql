import { useEffect, useMemo, useRef, useState } from "react";
import { filterCommands, type Command } from "../lib/commands";

/**
 * md-notebook's command palette: one box that finds and runs any action, so no shortcut has to be
 * memorized. Type to filter, ↑/↓ to choose, Enter to run, Esc to close. Mounted only while open.
 * A query that starts with "?" lists only the commands that have a shortcut.
 */
export function CommandPalette({ commands, onClose }: { commands: readonly Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Where the keyboard was, so a command acts on the same place and Esc returns to it.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const keysOnly = query.startsWith("?");
  const shown = useMemo(
    () => (keysOnly ? filterCommands(commands.filter((c) => c.hotkey), query.slice(1)) : filterCommands(commands, query)),
    [commands, query, keysOnly],
  );

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => {
    onClose();
    if (before?.isConnected && before !== document.body) before.focus();
  };
  const run = (cmd: Command | undefined) => {
    if (!cmd || cmd.disabled) return;
    close();
    // Once the palette is gone, so a command that moves focus keeps it.
    requestAnimationFrame(() => cmd.run());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Typing here is the palette's alone: page-wide keys must not also act on it.
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = shown.length;
      if (n) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(shown[active]);
    } else if (e.key === "Tab") {
      e.preventDefault();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      // The key that opened it closes it, and the browser's own Ctrl+K stays out of the way.
      e.preventDefault();
      close();
    }
  };

  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded="true"
          value={query}
          placeholder="Type a command…"
          aria-label="Search commands"
          aria-controls="palette-list"
          aria-activedescendant={shown[active] ? `cmd-${shown[active].id}` : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul id="palette-list" ref={list} role="listbox" aria-label="Commands">
          {shown.length === 0 && (
            <li className="palette-empty">{keysOnly ? "No shortcut matches." : "No command matches."}</li>
          )}
          {shown.map((cmd, i) => (
            <li
              key={cmd.id}
              id={`cmd-${cmd.id}`}
              data-index={i}
              role="option"
              aria-selected={i === active}
              aria-disabled={cmd.disabled || undefined}
              className={i === active ? "active" : undefined}
              onMouseMove={() => setActive(i)}
              onClick={() => run(cmd)}
            >
              <span className="palette-group">{cmd.group}</span>
              <span className="palette-label">{cmd.label}</span>
              {cmd.hotkey && <kbd>{cmd.hotkey}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The header's search box: a button drawn as a text field, which opens the palette. */
export function PaletteButton({ onOpen, hotkey = "Ctrl+K" }: { onOpen: () => void; hotkey?: string }) {
  return (
    <button
      type="button"
      className="omnibox"
      aria-label="Search or run a command"
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Control+Shift+P"
      title={`Search or run a command (${hotkey})`}
      onClick={onOpen}
    >
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path
          d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Zm4.8-1.7L21 21"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span className="omnibox-text">Search or run a command…</span>
      <kbd>{hotkey}</kbd>
    </button>
  );
}
