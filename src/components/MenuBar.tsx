import { Fragment, useEffect, useState } from "react";
import { Menu as MenuIcon } from "lucide-react";
import { PaletteButton } from "./CommandPalette";

export interface MenuItem {
  label: string;
  /** Letter that runs the item while its menu is open; it must appear in the label. */
  accessKey: string;
  shortcut?: string;
  disabled?: boolean;
  /** Draws a line above the item. */
  startsGroup?: boolean;
  onSelect: () => void;
}

export interface Menu {
  label: string;
  /** Alt plus this letter opens the menu; it must appear in the label. */
  accessKey: string;
  items: MenuItem[];
}

interface MenuBarProps {
  menus: Menu[];
  /** While a dialog is open, its keys are its own. */
  suspended: boolean;
  onOpenPalette: () => void;
  onOpenDisplaySettings?: () => void;
  /** One button that holds every menu, for the layouts with a single toolbar. */
  compact?: boolean;
}

/** The one way into Display settings, at the right end of whichever bar the layout has. */
export function DisplayGear({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      className="lzs-gear-btn"
      aria-label="Display settings"
      aria-haspopup="dialog"
      title="Theme, header, density, text size, button size, this screen and the keyboard shortcuts"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onOpen}
    >
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path
          d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function UnderlinedLabel({ label, accessKey }: { label: string; accessKey: string }) {
  const at = label.toLowerCase().indexOf(accessKey);
  return (
    <span>
      {label.slice(0, at)}
      <span className="underline underline-offset-2">{label[at]}</span>
      {label.slice(at + 1)}
    </span>
  );
}

/**
 * File, Query and Tools. Focus stays where it was while a menu is open, so the editor keeps its selection and
 * the commands act on it; keys are caught on the window instead.
 */
export function MenuBar({ menus, suspended, onOpenPalette, onOpenDisplaySettings, compact = false }: MenuBarProps) {
  const [open, setOpen] = useState<{ menu: number; item: number } | null>(null);

  const run = (item: MenuItem) => {
    if (item.disabled) return;
    setOpen(null);
    item.onSelect();
  };

  useEffect(() => {
    if (suspended) {
      setOpen(null);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        // Another shortcut (AltGr arrives as Ctrl+Alt)
        if (key !== "control" && key !== "meta") setOpen(null);
        return;
      }

      const altMenu = e.altKey ? menus.findIndex((m) => m.accessKey === key) : -1;
      if (altMenu >= 0) {
        e.preventDefault();
        e.stopPropagation();
        setOpen((prev) => (prev?.menu === altMenu ? null : { menu: altMenu, item: 0 }));
        return;
      }

      if (!open || key === "alt" || key === "shift") return;
      // An open menu takes every key, so nothing is typed into the editor behind it
      e.preventDefault();
      e.stopPropagation();

      const { items } = menus[open.menu];
      const step = (by: number) =>
        setOpen({ menu: open.menu, item: (open.item + by + items.length) % items.length });
      const switchMenu = (by: number) =>
        setOpen({ menu: (open.menu + by + menus.length) % menus.length, item: 0 });

      if (key === "escape") setOpen(null);
      else if (key === "arrowdown") step(1);
      else if (key === "arrowup") step(-1);
      else if (key === "arrowright") switchMenu(1);
      else if (key === "arrowleft") switchMenu(-1);
      else if (key === "enter") run(items[open.item]);
      else {
        const item = items.find((i) => i.accessKey === key);
        if (item) run(item);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  const itemsOf = (menu: Menu, menuIndex: number) =>
    menu.items.map((item, itemIndex) => (
      <Fragment key={item.label}>
        {item.startsGroup && (
          <div role="separator" className="my-1 border-t border-border-subtle" />
        )}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => run(item)}
          onMouseEnter={() => setOpen({ menu: menuIndex, item: itemIndex })}
          className={`w-full px-3 py-1.5 flex items-center justify-between gap-6 text-left text-ink-100 disabled:text-ink-500 ${
            open?.item === itemIndex ? "bg-surface-750" : ""
          }`}
        >
          <UnderlinedLabel label={item.label} accessKey={item.accessKey} />
          {item.shortcut && (
            <span className="text-[10.5px] font-mono text-ink-400">{item.shortcut}</span>
          )}
        </button>
      </Fragment>
    ));

  if (compact) {
    return (
      <nav role="menubar" aria-label="Main menu" onMouseDown={(e) => e.preventDefault()} className="relative select-none shrink-0 text-xs">
        {open && <div className="fixed inset-0 z-30" onMouseDown={() => setOpen(null)} />}
        <button
          type="button"
          role="menuitem"
          aria-label="Menu"
          aria-haspopup="menu"
          aria-expanded={open !== null}
          title="File, Query and Tools (Alt+F, Alt+Q, Alt+T)"
          onClick={() => setOpen(open ? null : { menu: 0, item: 0 })}
          className="relative z-40 h-7 w-7 inline-flex items-center justify-center rounded text-ink-200 hover:bg-surface-800"
        >
          <MenuIcon className="w-4 h-4" />
        </button>
        {open && (
          <div
            role="menu"
            aria-label={menus[open.menu].label}
            className="absolute left-0 top-full z-40 w-max min-w-60 py-1 rounded-md bg-surface-900 border border-border-strong shadow-xl"
          >
            <div className="px-1.5 pb-1 mb-1 flex gap-1 border-b border-border-subtle">
              {menus.map((menu, i) => (
                <button
                  key={menu.label}
                  type="button"
                  role="menuitem"
                  aria-pressed={i === open.menu}
                  onClick={() => setOpen({ menu: i, item: 0 })}
                  className={`px-2.5 py-1 rounded ${i === open.menu ? "bg-surface-750 text-ink-50" : "text-ink-200 hover:bg-surface-800"}`}
                >
                  <UnderlinedLabel label={menu.label} accessKey={menu.accessKey} />
                </button>
              ))}
            </div>
            {itemsOf(menus[open.menu], open.menu)}
          </div>
        )}
      </nav>
    );
  }

  return (
    <nav
      role="menubar"
      aria-label="Main menu"
      // Keeps focus, and the editor's selection, where it was
      onMouseDown={(e) => e.preventDefault()}
      className="h-6 px-1.5 flex items-stretch bg-surface-900 select-none shrink-0 text-xs"
    >
      {open && <div className="fixed inset-0 z-30" onMouseDown={() => setOpen(null)} />}
      {menus.map((menu, menuIndex) => {
        const isOpen = open?.menu === menuIndex;
        return (
          <div key={menu.label} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-keyshortcuts={`Alt+${menu.accessKey.toUpperCase()}`}
              onClick={() => setOpen(isOpen ? null : { menu: menuIndex, item: 0 })}
              onMouseEnter={() => open && !isOpen && setOpen({ menu: menuIndex, item: 0 })}
              className={`relative z-40 h-full px-2.5 rounded-sm transition-colors ${
                isOpen ? "bg-surface-750 text-ink-50" : "text-ink-200 hover:bg-surface-800"
              }`}
            >
              <UnderlinedLabel label={menu.label} accessKey={menu.accessKey} />
            </button>
            {isOpen && (
              <div
                role="menu"
                aria-label={menu.label}
                className="absolute left-0 top-full z-40 w-max min-w-52 py-1 rounded-md bg-surface-900 border border-border-strong shadow-xl"
              >
                {itemsOf(menu, menuIndex)}
              </div>
            )}
          </div>
        );
      })}
      <PaletteButton
        hotkey="Ctrl+Shift+P"
        onOpen={() => {
          setOpen(null);
          onOpenPalette();
        }}
      />
      {onOpenDisplaySettings && (
        <DisplayGear
          onOpen={() => {
            setOpen(null);
            onOpenDisplaySettings();
          }}
        />
      )}
    </nav>
  );
}
