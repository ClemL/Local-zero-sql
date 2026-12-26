# Getting started with LocalZeroSQL

LocalZeroSQL is a small Windows desktop client for SQL Server and Azure SQL. You write T-SQL in a
Monaco editor, run it, and read the results in a fast grid. Queries and results travel only between
your PC and your database: there is no backend, no telemetry and no cloud sync.

![LocalZeroSQL with a query on the Dev connection and its results in the grid](images/workspace.png)

**Other pages:** [Features](features.md) · [README](../README.md)

---

## What you need

- **Windows 10 or 11** with the WebView2 runtime (the installer adds it if it is missing).
- **A SQL Server or Azure SQL database** you can reach from your PC.
- **A way to sign in:** Microsoft Entra ID (interactive, default credential chain, service principal,
  managed identity and more), Windows integrated security, or a SQL login.

To build and run from source on a vanilla Windows PC, run the bootstrap script (it installs missing tools with `winget`, builds the `.NET 10` sidecar, installs npm dependencies, and launches the app):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run
```

See the README's [Prerequisites & Quick Setup](../README.md#prerequisites--quick-setup-vanilla-windows-1011-pc) and [Build, Run & Test](../README.md#build-run--test) for manual steps, `.msi`/`.exe` installer builds, and troubleshooting.

## How a query travels

```mermaid
flowchart LR
    subgraph pc["Your PC"]
        ui["LocalZeroSQL window<br/>editor, grid, Object Explorer"]
        host["Tauri host (Rust)<br/>Windows Credential Manager"]
        engine[".NET 10 sidecar<br/>Microsoft.Data.SqlClient<br/>Read-Only guard"]
    end
    db[("SQL Server or<br/>Azure SQL")]
    ui -->|"invoke"| host -->|"JSON-RPC over stdin"| engine
    engine -->|"TDS, encrypted"| db
    engine -.->|"blocked locally"| guard["Writes on a<br/>read-only connection"]
```

The Read-Only guard checks the statement inside the sidecar, before anything is sent to the server.

## Your first query

![Typing a query, pressing F5 and reading the results](images/first-query.gif)

### 1. Add a connection

Press **+** beside **Connections** (or the **Add New Connection** button in the toolbar). Give it a name,
pick its environment (**Dev**, **Staging** or **Prod**), choose a template from **Quick Templates** and
fill in the server and database. **Test** checks it before you save.

The connection string is stored encrypted in Windows Credential Manager, never in a file. A **Prod**
connection starts in Read-Only mode.

<img src="images/connection.png" alt="The New SQL Connection dialog with environment, templates and the connection string" width="620">

### 2. Pick it and a database

Click the connection in the sidebar, or choose it in the toolbar. The colored stripe across the top and the
badge show which environment you are on: green for Dev, amber for Staging, red for Prod. The second list
switches the database for this tab.

### 3. Write and run

Type T-SQL in the editor. Autocomplete knows the schemas, tables and columns that Object Explorer has
loaded. Press **F5** or **Ctrl+Enter** to run the selection, or the whole tab if nothing is selected.
**Shift+F5** cancels a running query on the server.

### 4. Read the results

Each result set gets a tab in the grid. Sort and filter the rows, resize columns (double-click to fit), and
copy as TSV, Markdown or an `IN (...)` list. **Messages** shows row counts, `PRINT` output and errors.

## Finding a command

Press **Ctrl+Shift+P**, or the search box in the menu bar, and type part of a command's name: *plan*, *cancel*,
*theme*. Each command shows its key. **F1** lists every shortcut, and **Ctrl+K, Ctrl+X** opens the DBA snippets.

## Safety in your first week

- **Read-Only** (the shield button) blocks `UPDATE`, `DELETE`, `INSERT`, `DROP` and other writes before
  they leave your PC.
- An `UPDATE` or `DELETE` without a `WHERE` asks for confirmation, even when Read-Only is off.
- **Pin** keeps one connection for the tab, for `#temp` tables and explicit transactions; a badge warns
  while a transaction is open.
- **Ctrl+L** shows the estimated plan without running the query.

## Common questions

**Is my password saved?**
Only if you use SQL authentication, and then encrypted in Windows Credential Manager with the rest of the
connection string. Entra ID connections store no secret.

**Is my query history saved?**
No. History is kept in memory for the session and is gone when the app closes.

**Does it run on macOS or Linux?**
It is built and tested for Windows; Credential Manager and the Entra ID broker are Windows features.

---

Next: [Features](features.md), the full tour.
