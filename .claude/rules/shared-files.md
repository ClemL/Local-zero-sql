---
paths:
  - "src/palette.css"
  - "src/lib/hotkeys.ts"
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
