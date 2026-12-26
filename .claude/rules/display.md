---
paths:
  - "src/index.css"
  - "src/palette.css"
  - "src/monacoSetup.ts"
  - "src/lib/display.ts"
  - "public/boot.js"
  - "tests/ui/display.spec.ts"
---

# Display settings, sizes and themes

- **Text size scales with `--text-scale`** (`0.75`, `0.9`, `1`, `1.15`, `1.3` from `:root[data-text="..."]`) without
  changing root `rem` spacing so larger text does not bloat control chrome. New UI rules use
  `calc(<n>px * var(--text-scale))`; Tailwind's `--text-xs` through `--text-lg` scale off `--text-scale`.
- **Density spacing lives in `[data-density="compact"]` and `[data-density="cozy"]`** in `src/index.css`. On a coarse
  pointer (`(hover: none), (pointer: coarse)`), buttons and selects are at least 44px tall in any density unless
  Display settings → Button size is Medium or Small.
- **Button size rules sit at the end of `src/index.css`** so `:root[data-buttons="medium"]` (32px cap for touch and
  Cozy) and `:root[data-buttons="small"]` (24px WCAG 2.2 minimum target) outrank density, Tailwind height utilities,
  and coarse-pointer rules.
- **Display settings apply before first paint** via `public/boot.js` (loaded synchronously in `index.html`, no inline
  script because Tauri's CSP sets `script-src 'self'`). Keep its storage keys (`lzs:theme`, `lzs:header`, `lzs:density`,
  `lzs:text-size`, `lzs:button-size`, plus legacy `localzerosql.theme` migration) and allowlists in step with
  `src/lib/display.ts`.
- **Light, Dark, OLED, and High contrast take their colours from `src/palette.css`**, shared verbatim with ZipToContext
  and the owner's other apps and mapped onto `--surface-*`, `--ink-*`, and `--border-*` in `src/index.css`. Never edit
  a colour in `src/palette.css` for this app alone. System resolves to `light` or `dark` via `prefers-color-scheme` and
  stays subscribed to scheme changes while active.
- **Monaco themes live in `src/monacoSetup.ts`** (`localzerosql-dark`, `localzerosql-light`, `localzerosql-oled`,
  `localzerosql-contrast`, `localzerosql-terminal`, `localzerosql-paper`, `localzerosql-fluent`) using explicit 6-digit hex matching `src/palette.css` and `src/looks.css`.
