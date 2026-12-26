import { useEffect, useMemo, useRef, useState } from "react";
import { filterCommands, type Command } from "../lib/commands";

/** A command that can also put its text into the query, with Tab. */
export type Finding = Command & { insert?: () => void };

interface FinderPaletteProps {
  /** Tables, views, procedures and past queries: long lists, so they show once something is typed. */
  findings: readonly Finding[];
  commands: readonly Command[];
  onClose: () => void;
}

const MAX_SHOWN = 100;

/**
 * The Command line layout's palette. It looks and works like CommandPalette, which the owner's apps share unchanged,
 * and also finds what the hidden Object Explorer and history hold. ">" lists only commands, "@" only connections and
 * "?" only the commands that have a shortcut, as in the shared palette.
 */
export function FinderPalette({ findings, commands, onClose }: FinderPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const found = useMemo((): Finding[] => {
    const rest = query.slice(1);
    if (query.startsWith(">")) return filterCommands(commands, rest);
    if (query.startsWith("?")) return filterCommands(commands.filter((c) => c.hotkey), rest);
    if (query.startsWith("@")) return filterCommands(commands.filter((c) => c.group === "Connect"), rest);
    return query.trim() ? [...filterCommands(findings, query), ...filterCommands(commands, query)] : [...commands];
  }, [query, commands, findings]);
  const shown = found.slice(0, MAX_SHOWN);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => {
    onClose();
    if (before?.isConnected && before !== document.body) before.focus();
  };
  const run = (action: (() => void) | undefined) => {
    if (!action) return;
    close();
    // Once the palette is gone, so an action that moves focus keeps it
    requestAnimationFrame(action);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const item = shown[active];
    const ctrlK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
    if (!ctrlK && !["Escape", "ArrowDown", "ArrowUp", "Enter", "Tab"].includes(e.key)) return;
    e.preventDefault();
    if (ctrlK || e.key === "Escape") close();
    else if (e.key === "Enter") run(item?.disabled ? undefined : item?.run);
    else if (e.key === "Tab") run(item?.insert);
    else if (shown.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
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
          placeholder="Find a table, a past query or a command…"
          aria-label="Search tables, history and commands"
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
        <ul id="palette-list" ref={list} role="listbox" aria-label="Results">
          {shown.length === 0 && <li className="palette-empty">Nothing matches.</li>}
          {shown.map((item, i) => (
            <li
              key={item.id}
              id={`cmd-${item.id}`}
              data-index={i}
              role="option"
              aria-selected={i === active}
              aria-disabled={item.disabled || undefined}
              className={i === active ? "active" : undefined}
              onMouseMove={() => setActive(i)}
              onClick={() => run(item.disabled ? undefined : item.run)}
            >
              <span className="palette-group">{item.group}</span>
              <span className="palette-label">{item.label}</span>
              {item.hotkey ? <kbd>{item.hotkey}</kbd> : item.insert && i === active && <kbd>Tab inserts columns</kbd>}
            </li>
          ))}
          {found.length > shown.length && (
            <li className="palette-empty">{(found.length - shown.length).toLocaleString()} more. Type more to narrow them.</li>
          )}
        </ul>
        <p className="px-3 py-1.5 text-[11px] text-ink-400 border-t border-border-subtle">
          <kbd>&gt;</kbd> commands <kbd>@</kbd> connections <kbd>?</kbd> shortcuts
        </p>
      </div>
    </div>
  );
}
