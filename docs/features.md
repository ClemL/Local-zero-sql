# LocalZeroSQL features

A tour of what LocalZeroSQL does, with pictures. New to it? Start with
[Getting started](getting-started.md). The [README](../README.md) lists the stack and how to build it.

The pictures were taken from the app's frontend with the database replaced by made-up answers
(`docs/capture/mockHost.ts`); the servers, tables and rows in them are invented.

## Contents

- [How it works](#how-it-works)
- [Connections and environments](#connections-and-environments)
- [The editor](#the-editor)
- [Results grid and export](#results-grid-and-export)
- [Messages, errors and statistics](#messages-errors-and-statistics)
- [Safety: Read-Only guard and missing WHERE](#safety-read-only-guard-and-missing-where)
- [Estimated plans](#estimated-plans)
- [Object Explorer](#object-explorer)
- [DBA snippets and history](#dba-snippets-and-history)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Layouts](#layouts)
- [Display settings and themes](#display-settings-and-themes)
- [Security](#security)

---

## How it works

```mermaid
sequenceDiagram
    participant UI as Editor and grid
    participant Host as Tauri host (Rust)
    participant Engine as .NET 10 sidecar
    participant DB as SQL Server / Azure SQL
    UI->>Host: execute_query (SQL, connection id, read-only)
    Host->>Host: read the connection string from Credential Manager
    Host->>Engine: JSON-RPC request over stdin
    Engine->>Engine: Read-Only guard, missing-WHERE check, split on GO
    Engine->>DB: each batch over TDS
    DB-->>Engine: result sets and messages
    Engine-->>Host: JSON-RPC response over stdout
    Host-->>UI: result sets, messages, timings
```

The sidecar handles several requests at once, so **Shift+F5** or **Ctrl+C** reaches a running query and cancels it on the
server.

## Connections and environments

- Saved connections are listed in the sidebar with a colored dot for their environment.
- The stripe across the top of the window and the toolbar badge show the environment of the active tab:
  green for **Dev**, amber for **Staging**, red for **Prod**.
- **Quick Templates** fill in a connection string for Entra ID (interactive through the Windows broker,
  default credential chain, service principal), Windows integrated security or SQL authentication.
- **Test** connects and reports the server version and the time it took.
- Connection strings are stored encrypted in Windows Credential Manager.
- **Distant Server** is for a database far away, where every trip to the server is slow. It keeps a connection
  open instead of signing in again after a few minutes, shows Object Explorer from memory while the current
  version loads, and sets **Max Rows** to 1,000 unless you choose another value. The database, schema, table and
  column names are stored unencrypted on this PC until you edit or delete the connection. An open connection
  can stop an Azure serverless database from pausing.
- **Query > Disconnect All Queries** cancels running queries, closes every connection to every server and leaves
  each tab without one. It asks first if a query is running or a transaction is open.
- The **key** button, or **Tools > Clear Entra Token Cache**, clears the Entra ID token cache after your groups or roles change. It signs the accounts
  out of the app and closes pooled connections and pinned Entra sessions, which rolls back their open
  transactions. **Active Directory Default** may take its token from another tool, such as the Azure CLI;
  sign in again there too. A new group can take a few minutes to reach new tokens.

<img src="images/connection.png" alt="The New SQL Connection dialog" width="620">

## The editor

- Monaco, bundled locally, with T-SQL highlighting and several query tabs.
- **Autocomplete** for the schemas, tables, views, procedures, functions and columns Object Explorer has
  loaded, without asking the server.
- **F5** or **Ctrl+Enter** runs the selection, or the whole tab.
- **Ctrl+O** and **Ctrl+S** open and save `.sql` files; **Ctrl+K, Ctrl+C** and **Ctrl+K, Ctrl+U** comment
  and uncomment lines; **Ctrl+=**, **Ctrl+-** and **Ctrl+0** zoom.
- The database list switches the database per tab. **Pin** keeps a dedicated connection for the tab, so
  `#temp` tables and `BEGIN TRAN` survive between runs, with an `OPEN TRAN` badge while a transaction is open.

## Results grid and export

![A 400-row result in the grid, with a NULL shown in the last column](images/results-grid.png)

- **Stack** in the toolbar shows every result set in one view, one above the other, instead of a tab each.
  Copy, export and the footer apply to the grid you last clicked, marked with a blue edge.
- **Inline** in the toolbar shows messages with the results, in the order the server sent them. The app
  remembers both settings, and both start off.
- **Max Rows** limits how many rows of each result are shown. Later statements in the same batch still run.
- Virtualized, so 50,000 rows and more scroll smoothly.
- Sort, filter, drag to resize, double-click to fit a column.
- Select cells or rows for **Count**, **Non-Null**, **Distinct**, **Sum**, **Avg**, **Min** and **Max**.
- Drag over cells, or click one and **Shift+click** another, to select a block. **Ctrl+C** copies its values
  separated by commas; **Ctrl+Shift+C** puts the column names on the first line. Selected rows copy the same way.
- Copy as TSV with headers, Markdown, or a SQL `IN (...)` list.
- Hover over a date/time column header to turn the date, time, seconds and milliseconds on or off.
- Hover over a numeric column header for fixed decimals, US currency, scientific notation, rounding to an
  integer and thousands commas. Formats change the display only: copying and exporting use the original values.
- JSON and XML cells open pretty-printed; `datetime2(7)` keeps all seven digits.
- Export the loaded rows to CSV or JSON, or stream a large query straight from the sidecar to a file without
  holding it in memory (the download button in the toolbar).

## Messages, errors and statistics

**Messages** shows row counts, `PRINT` and `RAISERROR` output, and errors. With **Stats** on, the query runs
with `SET STATISTICS IO, TIME ON`, and the logical reads and CPU times appear here too.

![Messages with STATISTICS IO and TIME output](images/messages.png)

An error is underlined in the editor on the line SQL Server reported; click it in Messages to jump there.

![An invalid object name: the error in Messages and a marker on line 3](images/error.png)

## Safety: Read-Only guard and missing WHERE

**Read-Only** blocks `UPDATE`, `DELETE`, `INSERT`, `MERGE`, `DROP`, `TRUNCATE`, `ALTER`, `CREATE`, `GRANT`,
`REVOKE`, `DENY`, `EXEC`, `SELECT … INTO` and administrative statements. The check runs in the sidecar
before anything is sent, and ignores comments, string literals and bracketed names. New **Prod**
connections start with it on.

![An UPDATE on the Prod connection, blocked locally by the Read-Only guard](images/read-only-guard.png)

With Read-Only off, an `UPDATE` or `DELETE` without a top-level `WHERE` stops and asks first.

![The confirmation for a DELETE without a WHERE clause](images/missing-where.png)

## Estimated plans

**Ctrl+L** (or **Plan**) asks the server for the estimated plan with `SET SHOWPLAN_XML ON`, without running
the query. The summary shows each statement's estimated cost and rows and flags missing-index hints. **Save
.sqlplan** writes the plan for SSMS or another plan viewer, such as Execution Plan Analyzer.

![An estimated plan: one SELECT, its cost and rows, with a missing-index hint](images/plan.png)

## Object Explorer

A lazy tree of schemas, tables (with approximate row counts), views, procedures and functions. Expand a table
for its columns, types, keys and indexes. **▶ 1000** scripts a `SELECT TOP (1000)` with every column named;
**</>** scripts the definition into a new tab. Click a column to insert its name.

<img src="images/object-explorer.png" alt="Object Explorer with the Claims table expanded: columns, types and indexes" width="380">

![Expanding a table, scripting SELECT TOP (1000) and running it](images/object-explorer.gif)

## DBA snippets and history

**Ctrl+K, Ctrl+X** opens built-in diagnostic queries, which work offline: active requests, blocking chains,
the largest tables, missing-index recommendations, index fragmentation, the most expensive cached queries,
open transactions and a safe transaction template. Insert one or open it in a new tab.

![The DBA snippet palette](images/snippets.png)

**History** lists the session's queries with connection, database, time and row count, with search and
one-click reopen. It lives in memory only and is never written to disk.

![The session history drawer](images/history.png)

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| **Alt+F** | File menu: **O** Open, **S** Save, **A** Save As |
| **Alt+Q** | Query menu: **D** Disconnect All Queries, **C** Change Connection, **X** Execute, **E** Cancel, **P** Estimated Plan |
| **Alt+T** | Tools menu: **C** Clear Entra Token Cache, **O** Options |
| **F5** or **Ctrl+Enter** | Run the selection, or the whole tab |
| **Shift+F5**, or **Ctrl+C** while a query runs | Cancel the running query |
| **Ctrl+L** | Estimated plan |
| **Ctrl+Shift+P** | Command palette: run any action by name. Outside the editor, also **Ctrl+K** or **/** |
| **Ctrl+K, Ctrl+X** | DBA snippets |
| **F1**, or **?** outside the editor | Keyboard shortcuts |
| **Ctrl+R** | Show or hide results |
| **Ctrl+O** / **Ctrl+S** | Open / save a `.sql` file |
| **Ctrl+N** / **Ctrl+W** | New / close a tab |
| **Ctrl+K, Ctrl+C** / **Ctrl+K, Ctrl+U** | Comment / uncomment |
| **Ctrl+=** / **Ctrl+-** / **Ctrl+0** | Zoom the editor |
| **Ctrl+C** (in the grid) | Copy the selected cells or rows, separated by commas |
| **Ctrl+Shift+C** (in the grid) | The same, with the column names first |

## Layouts

**Tools > Options > Layout** rearranges the window, and so does the command palette (type `layout`). The choice is kept
between sessions. The queries, their results and the editor's undo history stay when you switch.

| Layout | What it is for |
|---|---|
| **Classic** | The default: Object Explorer on the left, the query above its results. |
| **Results first** | After a run the query folds to one line and the grid takes the window. A panel beside it shows the selected column's sum, average, minimum, maximum, distinct and NULL counts, and its display format. **Edit query** brings the editor back; so does an error. |
| **Notebook** | One `.sql` file as named queries, each with its own results. A comment line `-- %% Name` starts a query, so SSMS and `sqlcmd` still run the whole file. **F5** runs the query you are in; **Run all** goes from top to bottom and stops at the first error. Results are not saved in the file. |
| **Side by side** | The query on the left and its results on the right, with a narrow rail for Object Explorer, files, snippets and history. |
| **Compare servers** | Runs one query on every ticked connection and marks what differs: changed values, and rows that a server lacks. Only the active connection is ticked at first. |
| **One bar** | One toolbar, and the query or its results over the whole window. **Ctrl+R** switches. |
| **Command line** | The editor alone. The status bar reports the outcome and **Ctrl+R** opens the results. The command palette also finds tables, views, procedures and past queries: **Enter** opens one, **Tab** inserts a table's columns. |
| **Docked** | For a narrow window beside another app: the grid, and below it every column of the selected row. |

In a window under 960 pixels wide, Classic, Results first, Notebook, Side by side and Compare servers show as Docked
until the window is wider again.

Compare servers always runs Read-Only, whatever the tab or the connection allows, and each connection uses its own
default database. Rows are matched by the first column that is unique on the first server; tick other columns under
**Match rows by** to change that. Numbers are compared by value (`10.5` equals `10.50`) and identifiers with leading
zeros as text. It reads up to 20,000 rows per server and says so when there are more.

## Display settings and themes

The gear at the end of the menu bar holds the theme (System, Light, Dark, OLED, High contrast, Terminal,
Paper, Fluent), for the window and the editor alike, the header (Standard or Compact), density, text size,
button size and the keyboard shortcuts. Choices are remembered on this PC.

![The workspace in the Light theme](images/theme-light.png)

## Security

- No backend, telemetry, CDN or web font; a Content Security Policy allows only the app itself and its IPC.
- Connection strings are encrypted in Windows Credential Manager; nothing secret is written to a file.
- The Read-Only guard and the missing-WHERE check run on your PC before the server is contacted.
- Query history is in memory only.
- Database object names are written to disk only for connections marked **Distant Server**.
