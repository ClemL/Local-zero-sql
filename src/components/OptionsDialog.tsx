import { THEMES, type ThemeId } from "../lib/display";
import { LAYOUTS, NARROW_WINDOW, isSlim, type LayoutId } from "../lib/layout";
import { Dialog } from "./Dialog";

interface OptionsDialogProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  layout: LayoutId;
  onLayoutChange: (layout: LayoutId) => void;
  fontSize: number;
  minFontSize: number;
  maxFontSize: number;
  onFontSizeChange: (size: number) => void;
  stackResults: boolean;
  onToggleStackResults: () => void;
  inlineMessages: boolean;
  onToggleInlineMessages: () => void;
  onClose: () => void;
}

const FIELD =
  "h-7 px-2 rounded bg-surface-950 border border-border-strong focus:border-sky-500 focus:outline-none text-xs text-ink-100";

/** Settings that apply to the whole app. They take effect at once and are kept between sessions. */
export function OptionsDialog({
  theme,
  onThemeChange,
  layout,
  onLayoutChange,
  fontSize,
  minFontSize,
  maxFontSize,
  onFontSizeChange,
  stackResults,
  onToggleStackResults,
  inlineMessages,
  onToggleInlineMessages,
  onClose,
}: OptionsDialogProps) {
  const sizes = Array.from({ length: maxFontSize - minFontSize + 1 }, (_, i) => minFontSize + i);

  return (
    <Dialog title="Options" onClose={onClose}>
      <div className="p-4 space-y-4 text-xs text-ink-100">
        <label className="flex items-center justify-between gap-4">
          Theme
          <select
            data-autofocus
            value={theme}
            onChange={(e) => onThemeChange(e.target.value as ThemeId)}
            className={FIELD}
          >
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-1.5">
          <label className="flex items-center justify-between gap-4">
            Layout
            <select
              value={layout}
              aria-describedby="layout-tip"
              onChange={(e) => onLayoutChange(e.target.value as LayoutId)}
              className={FIELD}
            >
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <p id="layout-tip" className="text-[11px] text-ink-400">
            {LAYOUTS.find((l) => l.id === layout)?.tip}.
            {!isSlim(layout) && ` In a window under ${NARROW_WINDOW} px wide it shows as Docked.`}
          </p>
        </div>
        <label className="flex items-center justify-between gap-4">
          Editor font size
          <select
            value={fontSize}
            onChange={(e) => onFontSizeChange(Number(e.target.value))}
            className={FIELD}
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size} px
              </option>
            ))}
          </select>
        </label>
        <div className="pt-3 border-t border-border-subtle space-y-2.5">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={stackResults}
              onChange={onToggleStackResults}
              className="accent-sky-500"
            />
            Stack result sets in one view
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={inlineMessages}
              onChange={onToggleInlineMessages}
              className="accent-sky-500"
            />
            Show messages with the results
          </label>
        </div>
      </div>
      <div className="px-4 py-3 border-t border-border-subtle flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-7 px-3.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors"
        >
          Close
        </button>
      </div>
    </Dialog>
  );
}
