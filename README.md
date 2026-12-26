# LocalZeroSQL

Minimal, zero-egress Windows desktop SQL Server & Azure SQL query client built with **Tauri 2.13.1**, **React + TypeScript + locally bundled Monaco**, and a self-contained **.NET 10** `Microsoft.Data.SqlClient 8.0.0` sidecar.

**New here?** [Getting started](docs/getting-started.md) takes you from a new connection to your first results. [Features](docs/features.md) is a tour of the grid, the safety guards, plans, Object Explorer and snippets, with pictures.

![LocalZeroSQL with a query on a Dev connection and its results](docs/images/workspace.png)

## Security & Zero-Egress Guarantees
- **Zero-egress data path:** Query text, connection strings, schemas, and result sets travel **strictly** between the local desktop app and your target SQL Server / Azure SQL Database. No backend server, no telemetry, no remote CDNs, no Google Fonts, no cloud sync.
- **Strict Content Security Policy:** Configured in `src-tauri/tauri.conf.json` (`default-src 'self'`, `script-src 'self'`, `connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost`).
- **No plaintext secrets on disk:** Saved connection profiles and connection strings are stored encrypted via **Windows Credential Manager** (`CredWriteW` / `CredReadW` / `CredDeleteW` / `CredEnumerateW` with `CRED_TYPE_GENERIC`), never in plaintext JSON or SQLite.
- **Read-Only Guard:** Lexical T-SQL guard in the `.NET 10` engine blocks `UPDATE`, `DELETE`, `DROP`, `TRUNCATE`, `ALTER`, `INSERT`, `MERGE`, `CREATE`, `GRANT`, `REVOKE`, `DENY`, `EXEC`, `SELECT ... INTO`, and administrative statements locally before touching the wire (while safely ignoring comments, string literals, and bracketed identifiers). Automatically armed by default when creating `PROD` connections.

## Supported Authentication Modes
- **Microsoft Entra ID:**
  - `Active Directory Interactive` (native Windows Account Manager / WAM broker anchored to the LocalZeroSQL window `HWND`)
  - `Active Directory Default` (`DefaultAzureCredential` chain)
  - `Active Directory Service Principal`
  - `Active Directory Managed Identity` / `Integrated` / `Device Code` / `Workload Identity`
- **Windows Integrated Security** (`Integrated Security=True`)
- **SQL Server Authentication** (`User ID=...;Password=...`)

## Stack & Exact Versions
| Layer | Technology |
| --- | --- |
| Desktop Shell | Tauri `2.13.1` (`tauri`, `@tauri-apps/cli`), `@tauri-apps/api` `2.13.0` |
| Tauri Plugins | `@tauri-apps/plugin-dialog` `2.9.0`, `@tauri-apps/plugin-fs` `2.8.0`, `@tauri-apps/plugin-shell` `2.6.0` |
| SQL Sidecar | `.NET 10` self-contained single-file `win-x64` (`Microsoft.Data.SqlClient` `8.0.0`, `Microsoft.Data.SqlClient.Extensions.Azure` `8.0.0`) |
| IPC Protocol | Newline-delimited JSON-RPC 2.0 over `stdin` / `stdout` with concurrent request dispatch & immediate TDS `SqlCommand.Cancel()` |
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS (bundled locally) |
| Editor | `monaco-editor` (bundled locally via Vite worker, zero CDN) |
| Data Grid | `@tanstack/react-table` + `@tanstack/react-virtual` (virtualized 50k+ rows, sorting, filtering, cell inspection, CSV/JSON export) |
| Sidecar Tests | MSTest (`sidecar/LocalZeroSql.Engine.Tests`) |

## Repository Layout
```text
├── src/                               # TypeScript + React frontend
│   ├── components/
│   │   ├── ConnectionBar.tsx          # Server/DB badge, Prod/Staging/Dev safety stripe, Read-Only toggle, Execute/Cancel
│   │   ├── Sidebar.tsx                # Saved connections + lazy Object Explorer (Schemas, Tables, Views, Columns)
│   │   ├── QueryEditor.tsx            # Multi-tab locally bundled Monaco T-SQL editor (F5 / Ctrl+Enter / Shift+F5)
│   │   ├── ResultsPane.tsx            # Tabbed virtualized result grids + Messages tab + CSV/JSON export
│   │   ├── NotebookView, CompareView, SlimBar, SideRail, FinderPalette, ResultsDetail.tsx  # The other layouts' parts
│   │   └── ConnectionModal.tsx        # Add/Edit/Test ADO.NET connection strings with auth templates
│   ├── lib/
│   │   ├── layout.ts, notebook.ts, compare.ts  # Layout choice, `-- %%` cells, row comparison (pure, tested)
│   │   ├── ipc.ts                     # Typed Tauri invoke() wrappers
│   │   └── export.ts                  # RFC 4180 CSV & JSON serializers + Tauri dialog/fs export
│   └── App.tsx
├── src-tauri/                         # Tauri 2.13.1 Rust host
│   ├── capabilities/default.json      # Least-privilege dialog/fs/sidecar permissions
│   ├── binaries/                      # Target for compiled sidecar: sql-engine-x86_64-pc-windows-msvc.exe
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs                     # Tauri commands + WAM parent HWND forwarding
│   │   ├── sidecar.rs                 # Sidecar process supervisor & JSON-RPC ID correlator
│   │   └── credentials.rs             # Windows Credential Manager Win32 API wrapper
│   └── tauri.conf.json
├── sidecar/LocalZeroSql.Engine/       # .NET 10 C# sidecar project
│   ├── Program.cs                     # Concurrent stdin/stdout JSON-RPC 2.0 loop + Entra WAM provider setup
│   ├── SqlService.cs                  # SqlConnection, Cancel(), GO splitter, InfoMessage capture
│   ├── SchemaService.cs               # sys.databases / sys.schemas / sys.tables / sys.views / sys.columns
│   ├── ReadOnlyGuard.cs               # Lexical T-SQL read-only guard
│   └── Models.cs                      # Typed JSON-RPC & domain records
├── sidecar/LocalZeroSql.Engine.Tests/ # MSTest unit test suite
├── docs/                              # Getting started and Features pages; docs/capture retakes their pictures
└── scripts/
    ├── setup-windows.ps1              # Check for and install the Windows build tools
    ├── build-sidecar.ps1              # Publish win-x64 single-file sidecar on Windows
    └── build-sidecar.sh               # Cross-publish win-x64 / linux-x64 sidecar
```

## Prerequisites & Quick Setup (Vanilla Windows 10/11 PC)
- **Git**
- **Node.js 22+** & `npm`
- **Rust** toolchain (`rustc` / `cargo`), plus the **Visual Studio 2022 C++ Build Tools** (`Desktop development with C++`) on Windows
- **.NET 10 SDK**
- **Windows 10/11** with WebView2 Runtime (pre-installed on Windows 11)

On a fresh Windows PC, clone the repository and run `scripts\setup-windows.ps1`. It checks/installs any missing tools via `winget`, builds the `.NET 10` `win-x64` sidecar into `src-tauri\binaries\`, and runs `npm install`:
```powershell
git clone https://github.com/ClemL/Local-zero-sql.git
cd Local-zero-sql

# Full one-command setup (tools + sidecar + npm install):
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1

# Or set up and launch immediately in desktop dev mode:
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run

# Or set up and build standalone Windows .msi / .exe installers:
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -BuildInstaller

# Useful flags:
#   -CheckOnly     Report missing tools without installing or building
#   -InstallOnly   Install missing build tools only (skip sidecar & npm install)
```
> If `winget` installs tools for the first time and any tool is not yet visible on `PATH`, close and reopen PowerShell and re-run `powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run`.

## Build, Run & Test

### 1. Run Unit Tests
```powershell
# .NET 10 sidecar MSTest suite (connection parsing, GO splitter, ReadOnlyGuard, JSON-RPC router, token cache)
dotnet test .\sidecar\LocalZeroSql.slnx

# Rust host unit & sidecar integration tests
cargo test --manifest-path .\src-tauri\Cargo.toml
```

The results grid and Ctrl+C tests run the built frontend in a browser with a mock host, so they need no database (`npx playwright install chromium` once, or set `CHROMIUM_PATH`):
```bash
npm run build
npm run test:ui
```

### 2. Publish the .NET 10 Sidecar (Required Before Running Tauri)
> **Important:** Tauri bundles `src-tauri\binaries\sql-engine-x86_64-pc-windows-msvc.exe` during both `tauri dev` and `tauri build`. Run this step at least once (or run `setup-windows.ps1`) before starting Tauri.

On Windows (PowerShell):
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-sidecar.ps1
```
Produces `src-tauri\binaries\sql-engine-x86_64-pc-windows-msvc.exe`.

On Linux/macOS (cross-publish `win-x64` or `linux-x64`):
```bash
./scripts/build-sidecar.sh win-x64
```

### 3. Run in Desktop Development Mode
```powershell
npm install
npm run tauri dev
```
*(The first Rust compile takes ~1–3 minutes; subsequent runs start in seconds.)*

### 4. Build Windows Installers (`.msi` / `.exe`)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-sidecar.ps1
npm install
npm run tauri build
```
Built installers and executables are output to:
- `src-tauri\target\release\bundle\msi\LocalZeroSQL_0.1.0_x64_en-US.msi`
- `src-tauri\target\release\bundle\nsis\LocalZeroSQL_0.1.0_x64-setup.exe`
- `src-tauri\target\release\local-zero-sql.exe` *(keep `sql-engine.exe` in the same folder if moving the portable binary manually)*

### Troubleshooting (Windows Build)
- **`resource path binaries\sql-engine-x86_64-pc-windows-msvc.exe doesn't exist`:** The `.NET 10` sidecar hasn't been built yet. Run `powershell -ExecutionPolicy Bypass -File .\scripts\build-sidecar.ps1`, then re-run `npm run tauri dev`.
- **`linker 'link.exe' not found` during Rust compile:** Visual Studio Build Tools are missing the **"Desktop development with C++"** workload. Re-run `powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1` or add the workload in Visual Studio Installer, then reopen PowerShell.
- **PowerShell execution policy blocks `.ps1` scripts:** Run scripts with `powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1`.

### 5. Retake the Documentation Pictures
```bash
npm run build
npm run docs:images
```
Runs `docs/capture` with Playwright against the built frontend, with the Tauri host replaced by made-up answers (`docs/capture/mockHost.ts`), so no database is needed. The GIFs need `ffmpeg` on the PATH (`winget install Gyan.FFmpeg`); set `CHROMIUM_PATH` to use a Chromium outside Playwright's store.

## Keyboard Shortcuts
- `Alt+F`: File menu, then `O` Open, `S` Save, `A` Save As
- `Alt+Q`: Query menu, then `D` Disconnect All Queries, `C` Change Connection, `X` Execute, `E` Cancel, `P` Estimated Plan
- `Alt+T`: Tools menu, then `C` Clear Entra Token Cache, `O` Options
- `F5` or `Ctrl+Enter`: Execute selected SQL text (or full tab if no selection)
- `Shift+F5` or `Ctrl+C` (while a query runs): Cancel active query
- `Ctrl+L`: Show Estimated Execution Plan (`SET SHOWPLAN_XML ON`, without executing)
- `Ctrl+Shift+P`: Open the command palette, which runs any action by name (outside the editor, also `Ctrl+K` or `/`)
- `Ctrl+K, Ctrl+X`: Open built-in DBA Diagnostic Snippet Palette
- `F1` or `?`: List the keyboard shortcuts (inside the editor, `F1`)
- `Ctrl+R`: Toggle Results pane visibility (in the One bar layout: switch between the query and its results)
- `Ctrl+O` / `Ctrl+S`: Open / save local `.sql` script files
- `Ctrl+N` / `Ctrl+W`: New / close query tab
- `Ctrl+K, Ctrl+C` / `Ctrl+K, Ctrl+U`: Comment / uncomment selected lines
- `Ctrl+` / `Ctrl-` / `Ctrl+0`: Zoom editor font size in / out / reset
- `Ctrl+C` (in results grid): Copy the selected cells or rows as comma-separated values
- `Ctrl+Shift+C` (in results grid): The same, with the column names as the first line

## Productivity & Safety Features
- **Eight layouts** (Tools > Options > Layout): Classic, Results first, Notebook, Side by side, Compare servers, One bar, Command line and Docked. See [Features](docs/features.md#layouts).
- **Display settings:** The gear at the menu bar's end holds the theme (System, Light, Dark, OLED, High contrast, Terminal, Paper, Fluent) for the window and Monaco alike, the header (Standard or Compact), density, text size and button size, persisted locally.
- **Database Switcher & Pinned Sessions:** Switch `Initial Catalog` per tab from `sys.databases`, or pin a dedicated `SqlConnection` per tab for `#temp` tables and explicit `BEGIN TRAN` / `ROLLBACK` / `COMMIT` with a live `OPEN TRAN (@@TRANCOUNT)` warning badge.
- **Clear Entra Token Cache:** The key button signs Entra ID accounts out of the app and drops pooled and pinned Entra connections, so the next connection uses your current groups and roles.
- **Editor Diagnostics & Snippets:** SQL Server error line numbers render as red squiggly markers in Monaco and are clickable in the Messages tab; live ticking timer tracks running queries; built-in offline DBA snippet palette covers active queries, blocking chains, table sizes, missing indexes, and fragmentation.
- **Offline Schema-Aware Autocomplete:** Local Monaco T-SQL completions for schemas, tables, views, procedures, functions, and columns loaded by Object Explorer.
- **Expanded Object Explorer:** Lazy tree for tables (with fast `sys.dm_db_partition_stats` approximate row counts & indexes), views, stored procedures, and functions, plus 1-click **SELECT TOP (1000) with explicit columns** and **Script DDL / Definition**.
- **Data Grid & Large-Dataset Export:** Draggable column width resizing with double-click auto-fit, instant selection/column aggregates (`Count`, `Non-Null`, `Distinct`, `Sum`, `Avg`, `Min`, `Max`), row selection, cell-range and row copy as comma-separated values, Copy TSV / Markdown / SQL `IN (...)`, per-column date and number display formats, optional stacked result sets and inline messages, JSON/XML cell pretty-printer, full `datetime2(7)` precision, and O(1)-RAM **Direct Sidecar Streaming Export** to CSV/JSON.
- **Execution Plans & Diagnostics:** `SET STATISTICS IO, TIME ON` toggle into Messages, plus Estimated Execution Plan viewer with statement cost/row/missing-index summaries and `.sqlplan` export.
- **Distant Server Option:** Per connection: keeps a connection open, remembers Object Explorer names on this PC, and loads 1,000 rows by default.
- **RAM-Only Session History:** In-memory query history drawer (never written to disk) with search and 1-click re-open.
- **Missing-`WHERE` Write Safety Gate:** Detects `UPDATE` / `DELETE` statements lacking a top-level `WHERE` clause when Read-Only mode is off and requires explicit confirmation before execution.

