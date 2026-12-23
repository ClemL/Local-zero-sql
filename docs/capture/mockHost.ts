import type { Page } from "@playwright/test";

/**
 * Stands in for the Tauri host and the .NET sidecar so the frontend runs in a plain browser for the docs.
 * Every server, database, object and row here is made up; the host names use example.com.
 */
export async function installMockHost(page: Page, options: { theme?: "dark" | "light" } = {}): Promise<void> {
  await page.addInitScript((theme) => {
    if (theme) localStorage.setItem("localzerosql.theme", theme);

    type Row = (string | number | boolean | null)[];
    const connections = [
      { id: "c-dev", name: "Claims DW (Dev)", environment: "dev", readOnly: false, distant: false, dataSource: "sql-dev.example.com", initialCatalog: "ClaimsDW", authMode: "ActiveDirectoryInteractive" },
      { id: "c-stg", name: "Claims DW (Staging)", environment: "staging", readOnly: false, distant: false, dataSource: "sql-stg.example.com", initialCatalog: "ClaimsDW", authMode: "ActiveDirectoryInteractive" },
      { id: "c-prod", name: "Claims DW (Prod)", environment: "prod", readOnly: true, distant: false, dataSource: "sql-prod.example.com", initialCatalog: "ClaimsDW", authMode: "ActiveDirectoryInteractive" },
    ];
    const pharmacies = ["Harbor Pharmacy", "Main St Drug", "Lakeside Rx", "Riverside Pharmacy", "Elm Street Apothecary", "Northgate Pharmacy", "Bayview Drug", "Oak Hill Pharmacy"];
    const states = ["MA", "NH", "RI", "CT"];

    const claimsByPharmacy = () => {
      const rows: Row[] = pharmacies.map((p, i) => {
        const claims = 120 + ((i * 97) % 340);
        return [1001 + i, p, states[i % 4]!, claims, Math.round(claims * 39.41 * 100) / 100, `2026-11-${String(28 - i).padStart(2, "0")} 17:${String(10 + i * 3).padStart(2, "0")}:41.2730000`];
      });
      rows.sort((a, b) => (b[4] as number) - (a[4] as number));
      return {
        batchIndex: 0,
        resultSetIndex: 0,
        columns: [
          { name: "PharmacyId", dataTypeName: "int", isNullable: false },
          { name: "PharmacyName", dataTypeName: "nvarchar", isNullable: false },
          { name: "State", dataTypeName: "char", isNullable: false },
          { name: "Claims", dataTypeName: "int", isNullable: false },
          { name: "Paid", dataTypeName: "decimal", isNullable: true },
          { name: "LastFill", dataTypeName: "datetime2", isNullable: true },
        ],
        rows,
        truncated: false,
        totalRowsRead: rows.length,
      };
    };

    const claimsDetail = () => {
      const rows: Row[] = [];
      for (let i = 0; i < 400; i++) {
        rows.push([
          5001200 + i,
          `M${String(30410 + ((i * 13) % 97)).padStart(7, "0")}`,
          ["00093-7146-56", "00378-3855-93", "00591-0543-01", "68180-0513-01"][i % 4]!,
          `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`,
          [30, 60, 90][i % 3]!,
          Math.round((12.4 + ((i * 37) % 180)) * 107) / 100,
          i % 11 === 0 ? null : pharmacies[(i * 3) % pharmacies.length]!,
        ]);
      }
      return {
        batchIndex: 0,
        resultSetIndex: 0,
        columns: [
          { name: "ClaimId", dataTypeName: "bigint", isNullable: false },
          { name: "MemberId", dataTypeName: "varchar", isNullable: false },
          { name: "NDC", dataTypeName: "char", isNullable: false },
          { name: "FillDate", dataTypeName: "date", isNullable: false },
          { name: "Qty", dataTypeName: "int", isNullable: false },
          { name: "Paid", dataTypeName: "decimal", isNullable: true },
          { name: "PharmacyName", dataTypeName: "nvarchar", isNullable: true },
        ],
        rows,
        truncated: false,
        totalRowsRead: rows.length,
      };
    };

    const info = (text: string) => ({ severity: "info", text, timestamp: new Date().toISOString() });

    const execute = (input: { queryId: string; sql: string; readOnly: boolean; includeStatistics?: boolean; confirmDangerousWrite?: boolean }) => {
      const sql = input.sql;
      const base = { queryId: input.queryId, resultSets: [] as unknown[], messages: [] as unknown[], elapsedMs: 184, totalRowsAffected: -1, cancelled: false, openTransactionCount: 0 };
      const write = /\b(delete|update|insert|drop|truncate|merge|alter)\b/i.exec(sql);
      if (write && input.readOnly) {
        return { ...base, blockedByReadOnlyGuard: true, guardReason: `${write[1]!.toUpperCase()} is not allowed while Read-Only mode is on. Turn off Read-Only for this tab to run it.`, messages: [{ severity: "error", text: `Blocked locally by the Read-Only guard: ${write[1]!.toUpperCase()} statement.` }], elapsedMs: 0 };
      }
      if (/\b(delete|update)\b/i.test(sql) && !/\bwhere\b/i.test(sql) && !input.confirmDangerousWrite) {
        return { ...base, requiresDangerousWriteConfirmation: true, dangerousWriteWarning: "DELETE without a WHERE clause affects every row in dbo.ClaimsStaging.", elapsedMs: 0 };
      }
      if (/FROM\s+dbo\.Clams/i.test(sql)) {
        return { ...base, messages: [{ severity: "error", text: "Invalid object name 'dbo.Clams'.", number: 208, state: 1, lineNumber: 3, source: "Core Microsoft SqlClient Data Provider" }], elapsedMs: 41 };
      }
      if ((sql.match(/\bselect\b/gi)?.length ?? 0) > 1) {
        const detail = claimsDetail();
        return {
          ...base,
          resultSets: [{ ...claimsByPharmacy(), rows: claimsByPharmacy().rows.slice(0, 3) }, { ...detail, resultSetIndex: 1 }],
          messages: [
            { ...info("Starting"), afterResultSets: 0 },
            { ...info("(3 row(s) returned)"), afterResultSets: 1 },
            { ...info("Between the queries"), afterResultSets: 1 },
            { ...info(`(${detail.rows.length} row(s) returned)`), afterResultSets: 2 },
          ],
        };
      }
      if (/GROUP BY/i.test(sql)) {
        const set = claimsByPharmacy();
        const messages = [info(`(${set.rows.length} rows affected)`)];
        if (input.includeStatistics) {
          messages.unshift(
            info("Table 'Claims'. Scan count 1, logical reads 1842, physical reads 0, read-ahead reads 0."),
            info("Table 'Pharmacies'. Scan count 1, logical reads 2, physical reads 0, read-ahead reads 0."),
            info(" SQL Server Execution Times: CPU time = 31 ms,  elapsed time = 162 ms."),
          );
        }
        return { ...base, resultSets: [set], messages, totalRowsAffected: set.rows.length };
      }
      if (/@@SERVERNAME/i.test(sql)) {
        return { ...base, resultSets: [{ batchIndex: 0, resultSetIndex: 0, columns: [{ name: "ServerName", dataTypeName: "nvarchar", isNullable: true }, { name: "CurrentDatabase", dataTypeName: "nvarchar", isNullable: true }, { name: "AuthenticatedPrincipal", dataTypeName: "nvarchar", isNullable: true }, { name: "UtcNow", dataTypeName: "datetime2", isNullable: false }], rows: [["SQL-DEV-01", "ClaimsDW", "analyst@example.com", "2026-12-22 14:05:09.4418213"]], truncated: false, totalRowsRead: 1 }], messages: [info("(1 row affected)")], elapsedMs: 38 };
      }
      const set = claimsDetail();
      return { ...base, resultSets: [set], messages: [info(`(${set.rows.length} rows affected)`)], totalRowsAffected: set.rows.length, elapsedMs: 212 };
    };

    const objects: Record<string, { schema: string; name: string; objectType: string; rowCount?: number | null }[]> = {
      dbo: [
        { schema: "dbo", name: "Claims", objectType: "TABLE", rowCount: 18_420_311 },
        { schema: "dbo", name: "Drugs", objectType: "TABLE", rowCount: 41_208 },
        { schema: "dbo", name: "Members", objectType: "TABLE", rowCount: 220_514 },
        { schema: "dbo", name: "Pharmacies", objectType: "TABLE", rowCount: 1_288 },
        { schema: "dbo", name: "vClaimsByMonth", objectType: "VIEW" },
        { schema: "dbo", name: "usp_LoadClaims", objectType: "PROCEDURE" },
        { schema: "dbo", name: "ufn_NormalizeNdc", objectType: "FUNCTION" },
      ],
      stage: [{ schema: "stage", name: "ClaimsStaging", objectType: "TABLE", rowCount: 52_004 }],
    };
    const columns: Record<string, unknown[]> = {
      Claims: [
        { name: "ClaimId", dataType: "bigint", isNullable: false, isPrimaryKey: true, isIdentity: true },
        { name: "MemberId", dataType: "varchar", maxLength: 10, isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "PharmacyId", dataType: "int", isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "NDC", dataType: "char", maxLength: 13, isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "FillDate", dataType: "date", isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "Qty", dataType: "int", isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "Paid", dataType: "decimal", precision: 12, scale: 2, isNullable: true, isPrimaryKey: false, isIdentity: false },
      ],
      Pharmacies: [
        { name: "PharmacyId", dataType: "int", isNullable: false, isPrimaryKey: true, isIdentity: false },
        { name: "Name", dataType: "nvarchar", maxLength: 200, isNullable: false, isPrimaryKey: false, isIdentity: false },
        { name: "State", dataType: "char", maxLength: 2, isNullable: false, isPrimaryKey: false, isIdentity: false },
      ],
    };

    const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
      sidecar_health: () => ({ status: "ok", runtime: ".NET 10.0.1", sqlClientVersion: "8.0.0" }),
      list_connections: () => connections,
      get_connection_profile: (a) => {
        const c = connections.find((x) => x.id === a.id);
        return c ? { ...c, connectionString: `Server=tcp:${c.dataSource},1433;Database=${c.initialCatalog};Authentication=Active Directory Interactive;Encrypt=True;` } : null;
      },
      parse_connection_string: (a) => {
        const s = String(a.connectionString ?? "");
        const get = (k: string) => new RegExp(`${k}\\s*=\\s*([^;]+)`, "i").exec(s)?.[1]?.trim() ?? "";
        return { dataSource: get("Server|Data Source").replace(/^tcp:/i, ""), initialCatalog: get("Database|Initial Catalog"), authMode: get("Authentication") || "SqlPassword", encrypt: !/Encrypt\s*=\s*False/i.test(s), trustServerCertificate: /TrustServerCertificate\s*=\s*True/i.test(s), isValid: s.length > 0 };
      },
      save_connection: (a) => ({ ...(a.input as object), id: "c-new", dataSource: "sql-dev.example.com", initialCatalog: "ClaimsDW", authMode: "ActiveDirectoryInteractive" }),
      delete_connection: () => true,
      test_connection: () => ({ success: true, serverVersion: "17.00.1000", database: "ClaimsDW", dataSource: "sql-dev.example.com", authMode: "ActiveDirectoryInteractive", elapsedMs: 412 }),
      execute_query: (a) => execute(a.input as never),
      cancel_query: (a) => ({ queryId: a.queryId, found: true, cancelled: true }),
      clear_token_cache: () => ({ signedOutAccounts: 1, closedSessionIds: [], warning: null }),
      disconnect_all: () => ({ cancelledQueries: 0, closedSessions: 0 }),
      close_session: (a) => ({ sessionId: a.sessionId, closed: true }),
      check_query_safety: (a) => {
        const sql = String(a.sql);
        const m = /\b(delete|update)\b/i.exec(sql);
        return m && !/\bwhere\b/i.test(sql) ? { isDangerous: true, statementType: m[1]!.toUpperCase(), reason: `${m[1]!.toUpperCase()} without a WHERE clause affects every row.` } : { isDangerous: false };
      },
      estimated_plan: () => ({
        success: true,
        planXmls: ["<ShowPlanXML xmlns=\"http://schemas.microsoft.com/sqlserver/2004/07/showplan\" Version=\"1.6\"/>"],
        statements: [
          { statementText: "SELECT p.Name, COUNT(*) AS Claims, SUM(c.Paid) AS Paid FROM dbo.Claims AS c JOIN dbo.Pharmacies AS p ON p.PharmacyId = c.PharmacyId WHERE c.FillDate >= '2026-11-01' GROUP BY p.Name", statementType: "SELECT", estimatedSubtreeCost: 14.218, estimatedRows: 1288, hasMissingIndex: true },
        ],
        messages: [],
        elapsedMs: 63,
      }),
      schema_databases: () => [
        { name: "ClaimsDW", stateDesc: "ONLINE" },
        { name: "ReferenceData", stateDesc: "ONLINE" },
        { name: "master", stateDesc: "ONLINE" },
      ],
      schema_schemas: () => [
        { name: "dbo", tableCount: 4, viewCount: 1, procedureCount: 1, functionCount: 1 },
        { name: "stage", tableCount: 1, viewCount: 0, procedureCount: 0, functionCount: 0 },
      ],
      schema_objects: (a) => objects[String(a.schemaName)] ?? [],
      schema_columns: (a) => columns[String(a.objectName)] ?? [],
      schema_indexes: (a) =>
        a.objectName === "Claims"
          ? [
              { name: "PK_Claims", indexType: "CLUSTERED", isPrimaryKey: true, isUnique: true, columns: ["ClaimId"] },
              { name: "IX_Claims_FillDate", indexType: "NONCLUSTERED", isPrimaryKey: false, isUnique: false, columns: ["FillDate", "PharmacyId"] },
            ]
          : [],
      schema_definition: (a) => ({ schema: a.schemaName, name: a.objectName, objectType: "VIEW", definition: "CREATE VIEW dbo.vClaimsByMonth AS\nSELECT DATEFROMPARTS(YEAR(FillDate), MONTH(FillDate), 1) AS Month, COUNT(*) AS Claims, SUM(Paid) AS Paid\nFROM dbo.Claims\nGROUP BY DATEFROMPARTS(YEAR(FillDate), MONTH(FillDate), 1);" }),
    };

    let callbackId = 0;
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
      transformCallback: () => ++callbackId,
      convertFileSrc: (p: string) => p,
      invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
        const handler = handlers[cmd];
        // A short delay, so the running timer and spinners show as they would against a server.
        await new Promise((r) => setTimeout(r, cmd === "execute_query" ? 450 : 60));
        return handler ? handler(args) : null;
      },
    };
  }, options.theme);
}
