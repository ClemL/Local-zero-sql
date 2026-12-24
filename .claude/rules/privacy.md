---
paths:
  - "src-tauri/tauri.conf.json"
  - "src-tauri/capabilities/default.json"
  - "src-tauri/src/credentials.rs"
  - "sidecar/LocalZeroSql.Engine/ReadOnlyGuard.cs"
  - "index.html"
  - "public/boot.js"
  - "src/lib/schemaCache.ts"
  - "src/lib/display.ts"
---

# Privacy, zero egress, credentials and safety guards

- **Zero egress:** Queries, connection strings, schemas, and result sets travel strictly between the local desktop app
  and the target SQL Server or Azure SQL Database. Never add telemetry, analytics, remote CDNs, web fonts, or external
  fetch targets without explicit owner approval.
- **Tauri CSP (`src-tauri/tauri.conf.json`):** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' ipc:
  http://ipc.localhost https://ipc.localhost`. Never add `'unsafe-inline'` to `script-src` (pre-paint display settings
  run from external `public/boot.js`) and never widen `connect-src` to external origins.
- **Windows Credential Manager (`src-tauri/src/credentials.rs`):** Connection strings and secrets are stored exclusively
  via `CredWriteW` / `CredReadW` / `CredDeleteW` / `CredEnumerateW` (`CRED_TYPE_GENERIC`). Never persist connection
  strings, passwords, SQL text, or result rows in `localStorage`, session storage, or plaintext files.
- **Read-Only Guard (`sidecar/LocalZeroSql.Engine/ReadOnlyGuard.cs`):** Write and DDL statements (`UPDATE`, `DELETE`,
  `DROP`, `TRUNCATE`, `ALTER`, `INSERT`, `MERGE`, `CREATE`, `GRANT`, `REVOKE`, `DENY`, `EXEC`, `SELECT ... INTO`, and
  admin commands) are blocked lexically before touching the wire when Read-Only mode is armed (default on `prod`
  connections), while ignoring comments, string literals, and bracketed identifiers. Keep unit tests in
  `sidecar/LocalZeroSql.Engine.Tests/ReadOnlyGuardTests.cs` covering both blocked statements and false-positive cases.
- **Distant-server schema cache (`src/lib/schemaCache.ts`):** Object Explorer names may be cached in `localStorage`
  only for connections marked `distant: true`, and are cleared when a connection is edited or deleted. Non-distant
  connections leave no object names on disk.
