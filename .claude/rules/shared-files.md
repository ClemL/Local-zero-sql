---
paths:
  - "src/palette.css"
  - "src/lib/hotkeys.ts"
  - "src/looks.css"
  - "src/chrome.css"
  - "src/components/CommandPalette.tsx"
  - "src/lib/commands.ts"
---

# Files shared with the owner's other apps

These files are shared byte-identical with ZipToContext and the owner's other apps. Keep them identical (`sha1sum`) and
free of local imports; any change to either file is made in every copy together:

- `src/palette.css` — the shared themes' colour tokens (`--{light,dark,oled,contrast}-*`) and system font stacks
  (`--font-sans`, `--font-mono`), variables only. Matches `ZipToContext/app/palette.css`, `csv-analysis/app/palette.css`,
  `md-notebook/app/palette.css`, `release-logs/app/palette.css`, `Execution-plan-analyzer/apps/web/src/palette.css`,
  `notepad-zero/packages/core/src/palette.css`, and `excel-lite/src/palette.css`.
- `src/lib/hotkeys.ts` — the shared keyboard shortcut matcher, `STANDARD` bindings, `contextOf`, and `listenForHotkeys`.
  Matches `ZipToContext/lib/hotkeys.ts`, `csv-analysis/lib/hotkeys.ts`, `md-notebook/lib/hotkeys.ts`,
  `release-logs/lib/hotkeys.ts`, and `Execution-plan-analyzer/apps/web/src/lib/hotkeys.ts`.

## The md-notebook look

md-notebook is the reference for how the owner's apps look and work. Execution-plan-analyzer, excel-lite,
Local-zero-sql and notepad-zero share these files; a change to one is made in all four:

- `src/looks.css`: the colours and fonts of Terminal, Paper and Fluent (`--terminal-*`, `--paper-*`, `--fluent-*`), taken from
  md-notebook's `app/themes.css`. Variables only; the app's own stylesheet maps them, as it maps `palette.css`.
- `src/chrome.css`: the header's search box, the command palette, the skip link and `kbd`, drawn from `--ui-*`
  variables the app sets.
- `src/components/CommandPalette.tsx`: the palette itself (the same markup in the apps that use React components for it).
- `src/lib/commands.ts`: the palette's filter, identical to md-notebook's `lib/commands.ts`.
