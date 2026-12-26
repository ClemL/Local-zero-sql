---
paths:
  - "src/lib/display.ts"
  - "src/lib/hotkeys.ts"
  - "public/boot.js"
  - "index.html"
  - "src/components/DisplaySettingsDialog.tsx"
  - "src/components/ShortcutsDialog.tsx"
  - "src/components/MenuBar.tsx"
  - "src/components/OptionsDialog.tsx"
---

# Display settings: the standard shared by the owner's apps

LocalZeroSQL follows the same Core Display settings standard as ZipToContext, notepad-zero, Execution-plan-analyzer,
excel-lite, csv-analysis, md-notebook, release-logs, vercel-prompts, climbing-training, and MtgaDash. A change to the
standard is made across every app.

- One entry point: a gear button at the right end of the top menu bar named "Display settings" (`aria-label`), with
  `aria-haspopup="dialog"` and a `title` listing what it holds:
  `Theme, header, density, text size, button size, this screen and the keyboard shortcuts`.
- Sections in this order: Theme, Header, Density, Text size, Button size, This screen (`data-testid="screen-size"`),
  Keyboard shortcuts…, Reset display settings.
- Keyboard shortcuts is a button that opens `ShortcutsDialog`, listing every shortcut by section; `?` and `F1` open it
  too (`STANDARD.help` in `src/lib/hotkeys.ts`). Inside Monaco, `F1` is bound to open `ShortcutsDialog` instead of
  Monaco's command palette.
- Themes are the shared five, in this order and with these ids: System (`system`, the default: Light or Dark by the
  device), Light (`light`), Dark (`dark`), OLED (`oled`), and High contrast (`contrast`). The legacy
  `localzerosql.theme` key migrates cleanly so existing saved themes keep working.
- The shared themes take their colours from `src/palette.css` (`--{light,dark,oled,contrast}-*` tokens), byte-identical
  with ZipToContext and the owner's other apps; `src/index.css` maps this app's variables onto them and
  `src/monacoSetup.ts` keeps Monaco's themes in step. Keep text at 4.5:1 (High contrast 7:1) on its background.
- Fonts are the system's: `var(--font-sans)` (Segoe UI Variable) for the interface and `var(--font-mono)` (Cascadia
  Code, Consolas) for code, both from `src/palette.css`. No web fonts.
- The app's own looks follow the shared five, in this order: Terminal (`terminal`), Paper (`paper`) and Fluent
  (`fluent`), from `looks.css`.
- Header, after Theme: Standard (`standard`, the default) or Compact (`compact`), set as `data-header` before first
  paint.
- The command palette opens from the header's search box and with `Ctrl+K`, `Ctrl+Shift+P` or `/` (in the editor only
  `Ctrl+Shift+P`, because `Ctrl+K` starts Monaco's chords), and lists every action with its key. A new action or setting is also a palette command.
- Density ids are `compact`, `normal` (the default), and `cozy`; labels Compact, Normal, Cozy.
- Text sizes are `75`, `90`, `100` (the default), `115`, and `130`.
- Button size, right after Text size: ids `auto` (the default: density and pointer decide), `medium` (32px cap), and
  `small` (24px, the WCAG 2.2 minimum target), set as `data-buttons` on `<html>` by `public/boot.js` and
  `applyDisplay()`.
- Defaults are stored as no key at all (`lzs:theme`, `lzs:density`, `lzs:text-size`, `lzs:button-size`) so Reset leaves
  storage clean. Renaming a stored id needs a migration in both `public/boot.js` and `src/lib/display.ts`, with a test.
