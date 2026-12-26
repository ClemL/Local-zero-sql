import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  BUTTON_SIZES,
  DEFAULTS,
  DENSITIES,
  HEADERS,
  TEXT_SIZES,
  THEMES,
  type Display,
} from "../lib/display";
import { STANDARD, allKeysLabel } from "../lib/hotkeys";

interface DisplaySettingsDialogProps {
  display: Display;
  onChange: (next: Display) => void;
  onOpenShortcuts: () => void;
  onClose: () => void;
}

function screenText(): string {
  const dpr = Math.round(window.devicePixelRatio * 100) / 100;
  return `${window.innerWidth} × ${window.innerHeight} CSS pixels at ${dpr}× (screen ${window.screen.width} × ${window.screen.height})`;
}

/**
 * Core Display settings in the owner's standard order:
 * Theme, Header, Density, Text size, Button size, This screen, Keyboard shortcuts, Reset display settings.
 */
export function DisplaySettingsDialog({
  display,
  onChange,
  onOpenShortcuts,
  onClose,
}: DisplaySettingsDialogProps) {
  const [screen, setScreen] = useState(screenText);
  const firstRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstRef.current?.focus();
    const onResize = () => setScreen(screenText());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, []);

  const group = <T extends string>(
    label: string,
    items: readonly { id: T; label: string; tip?: string }[],
    current: T,
    choose: (id: T) => void,
    ref?: React.Ref<HTMLButtonElement>
  ) => {
    const id = `lzs-display-${label.toLowerCase().replace(/\W+/g, "-")}`;
    return (
      <div className="lzs-display-group">
        <div className="lzs-display-legend" id={id}>
          {label}
        </div>
        <div className="lzs-seg" role="group" aria-labelledby={id}>
          {items.map((item, idx) => (
            <button
              key={item.id}
              ref={idx === 0 ? ref : undefined}
              type="button"
              className="lzs-btn"
              aria-pressed={current === item.id}
              title={item.tip}
              onClick={() => choose(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const helpKeys = allKeysLabel(STANDARD.help.keys);

  return (
    <div
      // Under the gear that opens it, like a menu, so a change shows on the app behind it
      className="fixed inset-0 z-50 flex items-start justify-end px-2 pb-2 pt-8"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lzs-display-title"
        className="w-full max-w-md max-h-full rounded-lg bg-surface-900 border border-border-strong shadow-2xl overflow-y-auto"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between bg-surface-850">
          <h2 id="lzs-display-title" className="text-sm font-semibold text-ink-50">
            Display settings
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

        <div className="lzs-display-body">
          {group("Theme", THEMES, display.theme, (theme) => onChange({ ...display, theme }), firstRef)}
          {group("Header", HEADERS, display.header, (header) => onChange({ ...display, header }))}
          {group("Density", DENSITIES, display.density, (density) => onChange({ ...display, density }))}
          {group("Text size", TEXT_SIZES, display.text, (text) => onChange({ ...display, text }))}
          {group("Button size", BUTTON_SIZES, display.buttons, (buttons) => onChange({ ...display, buttons }))}

          <div className="lzs-display-group">
            <div className="lzs-display-legend">This screen</div>
            <p className="lzs-muted" data-testid="screen-size">
              {screen}
            </p>
          </div>

          <div className="lzs-display-group">
            <button
              type="button"
              className="lzs-btn lzs-btn-row"
              title={`Every key, by section (${helpKeys})`}
              onClick={onOpenShortcuts}
            >
              <span>Keyboard shortcuts…</span>
              <kbd >{helpKeys}</kbd>
            </button>
          </div>

          <div className="lzs-display-group">
            <button
              type="button"
              className="lzs-btn lzs-btn-row"
              onClick={() => onChange({ ...DEFAULTS })}
            >
              <span>Reset display settings</span>
            </button>
          </div>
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
