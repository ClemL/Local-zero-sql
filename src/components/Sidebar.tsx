import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Columns3,
  Database,
  Eye,
  FileCode2,
  FolderClosed,
  FunctionSquare,
  KeyRound,
  ListTree,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from "lucide-react";
import {
  fetchObjectColumns,
  fetchObjectDefinition,
  fetchObjectIndexes,
  fetchSchemaObjects,
  fetchSchemas,
} from "../lib/ipc";
import { loadRemembered } from "../lib/schemaCache";
import { updateSchemaAutocomplete } from "../monacoSetup";
import type {
  ColumnNode,
  IndexNode,
  SavedConnectionSummary,
  SchemaNode,
  SchemaObjectNode,
} from "../types";

interface SidebarProps {
  connections: SavedConnectionSummary[];
  activeConnection: SavedConnectionSummary | null;
  activeDatabase: string | null;
  onSelectConnection: (id: string) => void;
  onNewConnection: () => void;
  onEditConnection: (id: string) => void;
  onDeleteConnection: (id: string) => void;
  onInsertSql: (snippet: string) => void;
  onOpenSqlInNewTab: (title: string, sql: string) => void;
  /** Load every schema's objects, not only the expanded ones, so the palette can find them. */
  loadEverySchema?: boolean;
}

export interface SidebarHandle {
  objects: () => SchemaObjectNode[];
  /** Opens a SELECT TOP (1000) of a table or view, or a procedure's or function's script. */
  open: (obj: SchemaObjectNode) => void;
  columnNames: (obj: SchemaObjectNode) => Promise<string[]>;
}

function formatSqlType(col: ColumnNode): string {
  const dt = col.dataType.toLowerCase();
  if (
    dt === "varchar" ||
    dt === "nvarchar" ||
    dt === "char" ||
    dt === "nchar" ||
    dt === "varbinary" ||
    dt === "binary"
  ) {
    const len = col.maxLength === -1 ? "MAX" : col.maxLength ?? "";
    return `${dt}(${len})`;
  }
  if (dt === "decimal" || dt === "numeric") {
    return `${dt}(${col.precision ?? 18},${col.scale ?? 0})`;
  }
  return dt;
}

function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

export const Sidebar = forwardRef<SidebarHandle, SidebarProps>(function Sidebar({
  connections,
  activeConnection,
  activeDatabase,
  onSelectConnection,
  onNewConnection,
  onEditConnection,
  onDeleteConnection,
  onInsertSql,
  onOpenSqlInNewTab,
  loadEverySchema = false,
}, ref) {
  const [schemas, setSchemas] = useState<SchemaNode[]>([]);
  const [loadingSchemas, setLoadingSchemas] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const [expandedSchemas, setExpandedSchemas] = useState<Record<string, boolean>>({});
  const [objectsBySchema, setObjectsBySchema] = useState<Record<string, SchemaObjectNode[]>>({});
  const [loadingObjects, setLoadingObjects] = useState<Record<string, boolean>>({});

  const [expandedObjects, setExpandedObjects] = useState<Record<string, boolean>>({});
  const [columnsByObject, setColumnsByObject] = useState<Record<string, ColumnNode[]>>({});
  const [indexesByObject, setIndexesByObject] = useState<Record<string, IndexNode[]>>({});
  const [loadingObjectDetails, setLoadingObjectDetails] = useState<Record<string, boolean>>({});
  const [scriptingKey, setScriptingKey] = useState<string | null>(null);

  const [filter, setFilter] = useState("");

  // Push loaded schema metadata into Monaco's offline T-SQL completion provider
  useEffect(() => {
    const allObjects = Object.values(objectsBySchema).flat();
    const mappedCols: Record<string, { name: string; dataType: string }[]> = {};
    for (const [key, cols] of Object.entries(columnsByObject)) {
      mappedCols[key] = cols.map((c) => ({
        name: c.name,
        dataType: formatSqlType(c),
      }));
    }
    updateSchemaAutocomplete({
      schemas: schemas.map((s) => s.name),
      objects: allObjects.map((o) => ({
        schema: o.schema,
        name: o.name,
        objectType: o.objectType,
      })),
      columnsByObject: mappedCols,
    });
  }, [schemas, objectsBySchema, columnsByObject]);

  // Changes with the connection or database, so answers for the previous one are dropped when they arrive late
  const loadIdRef = useRef(0);

  const loadSchemas = useCallback(
    async (connectionId: string, dbOverride: string | null, distant: boolean) => {
      const loadId = ++loadIdRef.current;
      const isCurrent = () => loadIdRef.current === loadId;
      setLoadingSchemas(true);
      setSchemaError(null);
      setSchemas([]);
      setExpandedSchemas({});
      setObjectsBySchema({});
      setLoadingObjects({});
      setExpandedObjects({});
      setColumnsByObject({});
      setIndexesByObject({});
      setLoadingObjectDetails({});

      const loadObjects = async (schemaName: string) => {
        setLoadingObjects((prev) => ({ ...prev, [schemaName]: true }));
        try {
          await loadRemembered(
            distant,
            connectionId,
            `objects/${dbOverride ?? ""}/${schemaName}`,
            () => fetchSchemaObjects(connectionId, schemaName, dbOverride),
            (objs) => {
              if (isCurrent()) setObjectsBySchema((prev) => ({ ...prev, [schemaName]: objs }));
            }
          );
        } finally {
          if (isCurrent()) setLoadingObjects((prev) => ({ ...prev, [schemaName]: false }));
        }
      };

      try {
        let dboObjects: Promise<void> | null = null;
        await loadRemembered(
          distant,
          connectionId,
          `schemas/${dbOverride ?? ""}`,
          () => fetchSchemas(connectionId, dbOverride),
          (list) => {
            if (!isCurrent()) return;
            setSchemas(list);
            const dbo = list.find((s) => s.name.toLowerCase() === "dbo");
            if (dbo && !dboObjects) {
              setExpandedSchemas({ [dbo.name]: true });
              dboObjects = loadObjects(dbo.name);
              // Reported below; this only keeps an early failure from being unhandled
              dboObjects.catch(() => {});
            }
          }
        );
        await dboObjects;
      } catch (err) {
        if (isCurrent()) setSchemaError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isCurrent()) setLoadingSchemas(false);
      }
    },
    []
  );

  const activeDistant = activeConnection?.distant ?? false;
  useEffect(() => {
    if (!activeConnection) {
      loadIdRef.current++;
      setSchemas([]);
      setSchemaError(null);
      return;
    }
    void loadSchemas(activeConnection.id, activeDatabase, activeDistant);
  }, [activeConnection?.id, activeDatabase, activeDistant, loadSchemas]);

  const toggleSchema = async (schemaName: string) => {
    if (!activeConnection) return;
    const willExpand = !expandedSchemas[schemaName];
    setExpandedSchemas((prev) => ({ ...prev, [schemaName]: willExpand }));

    if (willExpand && !objectsBySchema[schemaName] && !loadingObjects[schemaName]) {
      const loadId = loadIdRef.current;
      const isCurrent = () => loadIdRef.current === loadId;
      setLoadingObjects((prev) => ({ ...prev, [schemaName]: true }));
      try {
        await loadRemembered(
          activeDistant,
          activeConnection.id,
          `objects/${activeDatabase ?? ""}/${schemaName}`,
          () => fetchSchemaObjects(activeConnection.id, schemaName, activeDatabase),
          (objs) => {
            if (isCurrent()) setObjectsBySchema((prev) => ({ ...prev, [schemaName]: objs }));
          }
        );
      } catch (err) {
        if (isCurrent()) setSchemaError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isCurrent()) setLoadingObjects((prev) => ({ ...prev, [schemaName]: false }));
      }
    }
  };

  const toggleObject = async (obj: SchemaObjectNode) => {
    if (!activeConnection) return;
    if (obj.objectType === "PROCEDURE" || obj.objectType === "FUNCTION") {
      // Clicking a procedure or function opens its OBJECT_DEFINITION directly
      await handleScriptDefinition(obj);
      return;
    }

    const key = `${obj.schema}.${obj.name}`;
    const willExpand = !expandedObjects[key];
    setExpandedObjects((prev) => ({ ...prev, [key]: willExpand }));

    if (willExpand && !columnsByObject[key] && !loadingObjectDetails[key]) {
      const loadId = loadIdRef.current;
      const isCurrent = () => loadIdRef.current === loadId;
      setLoadingObjectDetails((prev) => ({ ...prev, [key]: true }));
      try {
        await loadRemembered(
          activeDistant,
          activeConnection.id,
          `details/${activeDatabase ?? ""}/${key}`,
          async () => {
            const [columns, indexes] = await Promise.all([
              fetchObjectColumns(activeConnection.id, obj.schema, obj.name, activeDatabase),
              obj.objectType === "TABLE"
                ? fetchObjectIndexes(activeConnection.id, obj.schema, obj.name, activeDatabase).catch(
                    () => [] as IndexNode[]
                  )
                : ([] as IndexNode[]),
            ]);
            return { columns, indexes };
          },
          ({ columns, indexes }) => {
            if (!isCurrent()) return;
            setColumnsByObject((prev) => ({ ...prev, [key]: columns }));
            setIndexesByObject((prev) => ({ ...prev, [key]: indexes }));
          }
        );
      } catch (err) {
        if (isCurrent()) setSchemaError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isCurrent()) setLoadingObjectDetails((prev) => ({ ...prev, [key]: false }));
      }
    }
  };

  const handleSelectTopExplicit = async (obj: SchemaObjectNode) => {
    if (!activeConnection) return;
    const key = `${obj.schema}.${obj.name}`;
    let cols = columnsByObject[key];
    if (!cols) {
      try {
        cols = await fetchObjectColumns(
          activeConnection.id,
          obj.schema,
          obj.name,
          activeDatabase
        );
        setColumnsByObject((prev) => ({ ...prev, [key]: cols! }));
      } catch {
        cols = [];
      }
    }

    const colList =
      cols && cols.length > 0
        ? cols.map((c) => `    [${c.name}]`).join(",\n")
        : "    *";
    const sql = `SELECT TOP (1000)\n${colList}\nFROM [${obj.schema}].[${obj.name}];\n`;
    onOpenSqlInNewTab(`TOP 1000 ${obj.name}`, sql);
  };

  const handleScriptDefinition = async (obj: SchemaObjectNode) => {
    if (!activeConnection) return;
    const key = `${obj.schema}.${obj.name}`;
    setScriptingKey(key);
    try {
      const def = await fetchObjectDefinition(
        activeConnection.id,
        obj.schema,
        obj.name,
        activeDatabase
      );
      onOpenSqlInNewTab(`${def.name}.sql`, def.definition);
    } catch (err) {
      setSchemaError(err instanceof Error ? err.message : String(err));
    } finally {
      setScriptingKey(null);
    }
  };

  // Schemas it already asked for, so one that fails to load is not asked for again and again
  const requestedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!loadEverySchema || !activeConnection) return;
    const { id } = activeConnection;
    const loadId = loadIdRef.current;
    for (const { name } of schemas) {
      const request = `${loadId}/${name}`;
      if (objectsBySchema[name] || loadingObjects[name] || requestedRef.current.has(request)) continue;
      requestedRef.current.add(request);
      void loadRemembered(
        activeDistant,
        id,
        `objects/${activeDatabase ?? ""}/${name}`,
        () => fetchSchemaObjects(id, name, activeDatabase),
        (objs) => {
          if (loadIdRef.current === loadId) setObjectsBySchema((prev) => ({ ...prev, [name]: objs }));
        }
      ).catch(() => {
        // Expanding the schema in Object Explorer tries again and reports the error
      });
    }
  }, [loadEverySchema, schemas, objectsBySchema, loadingObjects, activeConnection, activeDatabase, activeDistant]);

  useImperativeHandle(ref, () => ({
    objects: () => Object.values(objectsBySchema).flat(),
    open: (obj) =>
      void (obj.objectType === "TABLE" || obj.objectType === "VIEW" ? handleSelectTopExplicit(obj) : handleScriptDefinition(obj)),
    columnNames: async (obj) => {
      if (!activeConnection) return [];
      const known = columnsByObject[`${obj.schema}.${obj.name}`];
      return (known ?? (await fetchObjectColumns(activeConnection.id, obj.schema, obj.name, activeDatabase))).map((c) => c.name);
    },
  }));

  const normalizedFilter = filter.trim().toLowerCase();

  const filteredSchemas = useMemo(() => {
    if (!normalizedFilter) return schemas;
    return schemas.filter((s) => {
      if (s.name.toLowerCase().includes(normalizedFilter)) return true;
      const objs = objectsBySchema[s.name] ?? [];
      return objs.some((o) => o.name.toLowerCase().includes(normalizedFilter));
    });
  }, [schemas, objectsBySchema, normalizedFilter]);

  return (
    <aside className="h-full flex flex-col bg-surface-900 border-r border-border-subtle select-none overflow-hidden">
      {/* Saved Connections Section */}
      <div className="border-b border-border-subtle">
        <div className="px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
            Connections
          </span>
          <button
            type="button"
            onClick={onNewConnection}
            title="New Connection"
            className="p-1 rounded hover:bg-surface-800 text-ink-300 hover:text-ink-50 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-36 overflow-y-auto px-1.5 pb-2 space-y-0.5">
          {connections.length === 0 ? (
            <button
              type="button"
              onClick={onNewConnection}
              className="w-full py-2.5 px-2 rounded border border-dashed border-border-strong hover:border-sky-500/60 text-xs text-ink-400 hover:text-sky-300 transition-colors text-center"
            >
              + Add SQL Server / Azure SQL
            </button>
          ) : (
            connections.map((conn) => {
              const isActive = activeConnection?.id === conn.id;
              const dotColor =
                conn.environment === "prod"
                  ? "bg-red-500"
                  : conn.environment === "staging"
                    ? "bg-amber-400"
                    : "bg-emerald-400";

              return (
                <div
                  key={conn.id}
                  onClick={() => onSelectConnection(conn.id)}
                  className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded cursor-pointer transition-colors ${
                    isActive
                      ? "bg-sky-500/15 text-ink-50"
                      : "hover:bg-surface-850 text-ink-200"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{conn.name}</div>
                      <div className="text-[10px] text-ink-400 font-mono truncate">
                        {conn.initialCatalog || conn.dataSource}
                      </div>
                    </div>
                  </div>
                  <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditConnection(conn.id);
                      }}
                      title="Edit connection"
                      className="p-1 rounded hover:bg-surface-750 text-ink-300 hover:text-ink-50"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConnection(conn.id);
                      }}
                      title="Delete connection"
                      className="p-1 rounded hover:bg-red-500/20 text-ink-400 hover:text-red-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Schema Explorer Header */}
      <div className="px-3 py-2 flex items-center justify-between border-b border-border-subtle">
        <div className="flex items-center gap-1.5 min-w-0">
          <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400 truncate">
            Object Explorer
            {activeDatabase ? ` • ${activeDatabase}` : ""}
          </span>
        </div>
        {activeConnection && (
          <button
            type="button"
            onClick={() =>
              void loadSchemas(activeConnection.id, activeDatabase, activeDistant)
            }
            disabled={loadingSchemas}
            title="Refresh Schemas"
            className="p-1 rounded hover:bg-surface-800 text-ink-300 hover:text-ink-50 disabled:opacity-40 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingSchemas ? "animate-spin" : ""}`}
            />
          </button>
        )}
      </div>

      {/* Filter Box */}
      {activeConnection && (
        <div className="px-2 py-1.5 border-b border-border-subtle">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter tables, views, procs..."
              className="w-full h-7 pl-7 pr-2 rounded bg-surface-950 border border-border-subtle focus:border-sky-500 focus:outline-none text-xs text-ink-100 placeholder:text-ink-500"
            />
          </div>
        </div>
      )}

      {/* Lazy Tree Content */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1.5 text-xs">
        {!activeConnection ? (
          <div className="px-2 py-6 text-center text-ink-400 text-xs">
            Select or create a connection to browse schemas, tables, views, procedures,
            functions, columns, and indexes.
          </div>
        ) : loadingSchemas && schemas.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-ink-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>Loading schemas...</span>
          </div>
        ) : schemaError ? (
          <div className="m-1.5 p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 text-[11px] leading-relaxed break-words">
            <div className="font-semibold mb-1">Schema load failed</div>
            {schemaError}
          </div>
        ) : filteredSchemas.length === 0 ? (
          <div className="px-2 py-6 text-center text-ink-400">
            No matching schemas or objects.
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredSchemas.map((schema) => {
              const isExpanded = !!expandedSchemas[schema.name];
              const isLoadingObjs = !!loadingObjects[schema.name] && !objectsBySchema[schema.name];
              const rawObjs = objectsBySchema[schema.name] ?? [];
              const visibleObjs = normalizedFilter
                ? rawObjs.filter(
                    (o) =>
                      o.name.toLowerCase().includes(normalizedFilter) ||
                      schema.name.toLowerCase().includes(normalizedFilter)
                  )
                : rawObjs;
              const totalCount =
                schema.tableCount +
                schema.viewCount +
                (schema.procedureCount ?? 0) +
                (schema.functionCount ?? 0);

              return (
                <div key={schema.name}>
                  <button
                    type="button"
                    onClick={() => void toggleSchema(schema.name)}
                    className="w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded hover:bg-surface-850 text-ink-200 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                      )}
                      <FolderClosed className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                      <span className="font-medium truncate">{schema.name}</span>
                    </span>
                    <span className="text-[10px] text-ink-400 font-mono shrink-0">
                      {totalCount}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="ml-3.5 pl-1.5 border-l border-border-subtle mt-0.5 space-y-0.5">
                      {isLoadingObjs ? (
                        <div className="flex items-center gap-1.5 py-1 px-2 text-[11px] text-ink-400">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Loading objects...
                        </div>
                      ) : visibleObjs.length === 0 ? (
                        <div className="py-1 px-2 text-[11px] text-ink-500">
                          (empty)
                        </div>
                      ) : (
                        visibleObjs.map((obj) => {
                          const objKey = `${obj.schema}.${obj.name}`;
                          const isExpandable =
                            obj.objectType === "TABLE" || obj.objectType === "VIEW";
                          const objExpanded = !!expandedObjects[objKey];
                          const isLoadingDetails = !!loadingObjectDetails[objKey] && !columnsByObject[objKey];
                          const cols = columnsByObject[objKey] ?? [];
                          const idxs = indexesByObject[objKey] ?? [];

                          return (
                            <div key={`${obj.objectType}:${objKey}`}>
                              <div className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded hover:bg-surface-850 text-ink-200">
                                <button
                                  type="button"
                                  onClick={() => void toggleObject(obj)}
                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                                >
                                  {isExpandable ? (
                                    objExpanded ? (
                                      <ChevronDown className="w-3 h-3 text-ink-400 shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-3 h-3 text-ink-400 shrink-0" />
                                    )
                                  ) : (
                                    <span className="w-3 shrink-0" />
                                  )}

                                  {obj.objectType === "TABLE" ? (
                                    <Table2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                  ) : obj.objectType === "VIEW" ? (
                                    <Eye className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                                  ) : obj.objectType === "PROCEDURE" ? (
                                    <FileCode2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                                  ) : (
                                    <FunctionSquare className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                  )}

                                  <span
                                    className="truncate font-mono text-[11.5px]"
                                    title={`[${obj.schema}].[${obj.name}] (${obj.objectType}${
                                      obj.rowCount != null
                                        ? `, ~${obj.rowCount.toLocaleString()} rows`
                                        : ""
                                    })`}
                                  >
                                    {obj.name}
                                  </span>
                                </button>

                                {/* Row count (hidden on hover when action buttons appear) */}
                                {obj.rowCount != null && (
                                  <span className="group-hover:hidden text-[10px] font-mono text-ink-500 shrink-0">
                                    {formatCompactCount(obj.rowCount)}
                                  </span>
                                )}

                                {/* Hover quick actions */}
                                <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                                  {isExpandable && (
                                    <button
                                      type="button"
                                      onClick={() => void handleSelectTopExplicit(obj)}
                                      title={`Script SELECT TOP (1000) with explicit columns from [${obj.schema}].[${obj.name}]`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-750 hover:bg-sky-600 text-[10px] text-ink-200 hover:text-white transition-colors"
                                    >
                                      <Play className="w-2.5 h-2.5 fill-current" />
                                      1000
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleScriptDefinition(obj)}
                                    disabled={scriptingKey === objKey}
                                    title={`Script ${obj.objectType} definition to new tab`}
                                    className="p-1 rounded bg-surface-750 hover:bg-surface-700 text-ink-200 hover:text-ink-50 transition-colors"
                                  >
                                    {scriptingKey === objKey ? (
                                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    ) : (
                                      <Code2 className="w-2.5 h-2.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {isExpandable && objExpanded && (
                                <div className="ml-4 pl-1.5 border-l border-border-subtle mt-0.5 space-y-0.5">
                                  {isLoadingDetails ? (
                                    <div className="flex items-center gap-1.5 py-1 px-2 text-[11px] text-ink-400">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Loading columns & indexes...
                                    </div>
                                  ) : (
                                    <>
                                      {cols.map((col) => (
                                        <button
                                          key={col.name}
                                          type="button"
                                          onClick={() => onInsertSql(`[${col.name}]`)}
                                          title={`Click to insert [${col.name}] (${formatSqlType(col)}${col.isNullable ? ", NULL" : ", NOT NULL"})`}
                                          className="w-full flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded hover:bg-surface-850 text-left transition-colors"
                                        >
                                          <span className="flex items-center gap-1.5 min-w-0">
                                            {col.isPrimaryKey ? (
                                              <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                                            ) : (
                                              <Columns3 className="w-3 h-3 text-ink-500 shrink-0" />
                                            )}
                                            <span className="font-mono text-[11px] text-ink-200 truncate">
                                              {col.name}
                                            </span>
                                          </span>
                                          <span className="font-mono text-[10px] text-ink-400 shrink-0">
                                            {formatSqlType(col)}
                                            {col.isNullable ? "?" : ""}
                                          </span>
                                        </button>
                                      ))}

                                      {idxs.length > 0 && (
                                        <div className="pt-1 mt-1 border-t border-border-subtle/70">
                                          <div className="px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-ink-500 flex items-center gap-1">
                                            <ListTree className="w-2.5 h-2.5" />
                                            Indexes ({idxs.length})
                                          </div>
                                          {idxs.map((idx) => (
                                            <div
                                              key={idx.name}
                                              title={`${idx.name} (${idx.indexType}${idx.isUnique ? ", UNIQUE" : ""}): ${idx.columns.join(", ")}`}
                                              className="px-1.5 py-0.5 text-[10.5px] font-mono text-ink-400 truncate flex items-center justify-between gap-1"
                                            >
                                              <span className="truncate text-ink-300">
                                                {idx.name}
                                              </span>
                                              <span className="text-[9.5px] text-ink-500 shrink-0">
                                                {idx.isPrimaryKey
                                                  ? "PK"
                                                  : idx.isUnique
                                                    ? "UQ"
                                                    : "IX"}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
});
