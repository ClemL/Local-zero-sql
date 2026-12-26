# CLAUDE.md

Guidance for Claude Code (and anyone else) working in this repository.

## Working agreements

* **Always start a new branch for each request.** Never commit to `main`, the default branch, and never stack an
  unrelated request on an earlier request's branch. If a request's PR has already been merged, restart from the latest
  `main`. Name the branch after the work (`claude/<short-description>`).
* **Open a pull request when the work is done**, against `main`, summarizing what changed and why.
* **Delete a branch once its pull request merges.** The repository's "Automatically delete head branches" setting
  (Settings › General) does it on merge. If the branch is still there, delete it with
  `git push origin --delete <branch>`, or say so where the push is refused.
* **A CI job GitHub never started is not a failed test.** When Actions refuses to start a job because the account's
  payment failed or its spending limit is reached (the job's annotation says so, and it ran no steps), ignore that
  red check and go by the local checks. If the owner says they are out of tokens, the local checks can be skipped
  too: merge when they ask.
* **Run the local checks before opening the PR:** `npm run build` (`tsc -b && vite build`) and `npm run test:ui`
  (Playwright UI tests against the built frontend with the mock host), plus `npm run test:sidecar` (`dotnet test`)
  when touching C# and `cargo test --manifest-path src-tauri/Cargo.toml` when touching Rust.
* **Post the links at the end of every response**, so they are one click away:
  * App: https://clems-local-zero-sql.vercel.app
  * Repo: https://github.com/ClemL/Local-zero-sql
* **Check UI work at desktop window sizes:** the Tauri window opens at 1440×900 with a 440×620 minimum
  (`src-tauri/tauri.conf.json`), and `playwright.ui.config.ts` tests at 1440×900; check 960×620 and Docked at 480×900
  too. Primary runtimes: WebView2 on Windows 10/11, plus current Edge and Chrome on Windows for browser preview and UI
  tests.

## What this is

A minimal, zero-egress Windows desktop SQL Server and Azure SQL query client built with Tauri 2, React 19 +
TypeScript + locally bundled Monaco Editor, and a self-contained .NET 10 `Microsoft.Data.SqlClient` sidecar speaking
newline-delimited JSON-RPC 2.0 over `stdin`/`stdout`. **Queries, connection strings, schemas, and result sets travel
strictly between this desktop app and the target SQL Server**: no backend server, no telemetry, no remote CDNs, and
no web fonts.

## Layout

```
public/          boot.js (applies saved display settings before first paint)
src/             App, main, index.css, palette.css (shared colours), monacoSetup, types
src/components/  MenuBar, ConnectionBar, Sidebar, QueryEditor, ResultsPane, DisplaySettingsDialog, ShortcutsDialog,
                 OptionsDialog, ConnectionModal, ChangeConnectionDialog, SnippetPalette, HistoryDrawer, CommandPalette, Dialog…
src/lib/         ipc (Tauri invoke), display, hotkeys (shared), export, cellFormat, schemaCache, textSelection
src-tauri/       Tauri 2 Rust host (lib.rs, sidecar.rs, credentials.rs, tauri.conf.json, capabilities/default.json)
sidecar/         .NET 10 engine (Program, SqlService, SchemaService, ReadOnlyGuard, EntraTokenCache) + MSTest suite
tests/ui/        Playwright UI specs against dist/ with docs/capture/mockHost.ts
docs/            getting-started.md, features.md, images/, capture/ (Playwright doc screenshot scripts)
scripts/         setup-windows.ps1, build-sidecar.ps1, build-sidecar.sh
```

README's "Repository Layout" section names the major files and build commands.

## Conventions that matter here

* **Zero egress and strict CSP:** `src-tauri/tauri.conf.json` sets `default-src 'self'; script-src 'self'; connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost`. Monaco is bundled locally via Vite worker (`src/monacoSetup.ts`); never load CDN assets, remote fonts, or external scripts.
* **Secrets live only in Windows Credential Manager** (`src-tauri/src/credentials.rs`, `CredWriteW` / `CredReadW` /
  `CredDeleteW` / `CredEnumerateW`). Never write connection strings or passwords to `localStorage`, JSON files, or logs.
* **Read-Only Guard and missing-WHERE safety gate:** `sidecar/LocalZeroSql.Engine/ReadOnlyGuard.cs` blocks writes and
  DDL lexically before touching the wire (armed by default on `prod` connections), and unfiltered `UPDATE`/`DELETE`
  statements require explicit confirmation when Read-Only mode is off. Keep comments, string literals, and bracketed
  identifiers safely ignored by the lexer.
* **Query history stays in memory only** (`App.tsx`), capped at 200 entries and never persisted to disk. Object Explorer
  names are cached in `localStorage` (`src/lib/schemaCache.ts`) only when a connection has `distant: true`; non-distant
  connections leave no object names on disk (`tests/ui/results.spec.ts` checks this).
* **Only UI preferences live in `localStorage`**: display settings (`lzs:theme`, `lzs:header`, `lzs:density`, `lzs:text-size`,
  `lzs:button-size`; defaults stored as no key at all so Reset leaves storage clean, migrating legacy
  `localzerosql.theme`), plus `localzerosql.editorFontSize`, `localzerosql.stackResults`,
  `localzerosql.inlineMessages`, and `localzerosql.layout` (no key for Classic).
* **Layouts** (`src/lib/layout.ts`, drawn in `App.tsx`) share one `QueryEditor`, which stays mounted and is hidden with
  `hidden`: unmounting it loses the undo history. `Sidebar` stays mounted too, because it feeds completion and
  `FinderPalette`. What `SlimBar` leaves out must be a palette command. `CompareView` always sends `readOnly: true`.
* **Display settings follow the owner's shared standard:** `src/palette.css` holds the shared theme tokens and system
  font stacks (byte-identical to ZipToContext and the owner's other apps); `src/index.css` maps `--surface-*`,
  `--ink-*`, and `--border-*` onto them for Light, Dark, OLED, and High contrast. `src/looks.css` adds Terminal, Paper and
  Fluent from md-notebook, and `src/monacoSetup.ts` matches all seven in Monaco.
* **The command palette lists every action** (`commands()` in `App.tsx`): a new menu item or toolbar button is added there
  too. `Ctrl+K`, `Ctrl+Shift+P` and `/` open it; inside Monaco only `Ctrl+Shift+P` does, because `Ctrl+K` starts chords.
  DBA snippets moved to `Ctrl+K, Ctrl+X`.
* **Keyboard shortcuts use `src/lib/hotkeys.ts`** (byte-identical to ZipToContext). `?` and `F1` open
  `ShortcutsDialog` (`STANDARD.help`); `QueryEditor.tsx` binds `F1` in Monaco so it opens `ShortcutsDialog` instead of
  Monaco's command palette. Keep `ShortcutsDialog` in step with `App.tsx`, `MenuBar.tsx`, and `QueryEditor.tsx`.
* **Menu bar focus stays in the editor** (`MenuBar.tsx` uses `onMouseDown={(e) => e.preventDefault()}`) so `Alt+F`,
  `Alt+Q`, `Alt+T`, and menu clicks preserve Monaco's selection for Execute. The Display settings gear button at the
  bar's right end stops `mousedown` propagation so dialog focus restoration works normally.

## Things that will bite you

* **`public/boot.js` is an external script, not inline.** Tauri's CSP sets `script-src 'self'` with no `'unsafe-inline'`.
  Any new display setting key or allowlist value in `src/lib/display.ts` needs the same update in `public/boot.js`.
* **Monaco refuses 3-digit hex and CSS variables.** Theme colors in `src/monacoSetup.ts` use explicit `#rrggbb` values
  matching `src/palette.css`.
* **Button size rules sit at the end of `src/index.css`** so `:root[data-buttons="medium"]` (32px cap) and
  `:root[data-buttons="small"]` (24px target) outrank density, Tailwind height utilities, and coarse-pointer rules.
* **UI tests run against `dist/`, not `vite dev`.** Always run `npm run build` before `npm run test:ui`;
  `playwright.ui.config.ts` serves `dist/` on port 4176 with `workers: 1` (tests share the clipboard) and mocks the
  Tauri host via `docs/capture/mockHost.ts`.
* **`Ctrl+C` while a query runs cancels the query** unless other text is selected (`App.tsx`, tested in
  `tests/ui/results.spec.ts`); `Ctrl+K, Ctrl+C` comments lines in Monaco without cancelling.

## Rules for single areas

Display settings (and the standard the owner's apps share), display CSS and theming, privacy and the Tauri CSP, and
shared files each have a file in `.claude/rules/`, which loads when Claude opens a file it covers.

## Testing

```bash
npm run build         # TypeScript check (tsc -b) + production frontend bundle in dist/
npm run test:ui       # Playwright UI tests against dist/ (run npm run build first)
npm run test:sidecar  # .NET 10 MSTest suite (sidecar/LocalZeroSql.Engine.Tests)
cargo test --manifest-path src-tauri/Cargo.toml
```

With Chromium outside Playwright's store: `CHROMIUM_PATH=/path/to/chrome npm run test:ui`.
`npm run docs:images` retakes the documentation screenshots and GIFs in `docs/images/`.

## Style

* Comments explain *why*, not *what*.
* UI text in clear American English.
* Keep dependencies minimal; add one only for a real reason.

## Editing this file

* Keep it under 200 lines. Each line should be something Claude would get wrong without it; explanations of how the
  code works belong in `README.md` or the code.
* Add a line after a repeated mistake or a review catch, written as a concrete, checkable instruction. Delete lines
  that are stale or contradict another.
* A rule for one area goes in `.claude/rules/<topic>.md` with `paths:` frontmatter; a multi-step procedure goes in a
  skill; a rule that must never bend goes in a hook or a permission rule.
* Do not add all-caps words for emphasis: they make Claude over-apply a rule.
