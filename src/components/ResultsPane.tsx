import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  Clock,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  GitBranch,
  ListFilter,
  Loader2,
  Maximize2,
  MessageSquareText,
  Search,
  SlidersHorizontal,
  ShieldAlert,
  Sigma,
  Table2,
  X,
  XCircle,
} from "lucide-react";
import {
  detectAndPrettyPrint,
  exportResultSetToDisk,
  exportSqlPlanToDisk,
  formatCellsAsCsv,
  formatColumnAsSqlInList,
  formatRowsAsMarkdown,
  formatRowsAsTsvWithHeaders,
  prettyPrintXml,
  type CellValue,
} from "../lib/export";
import {
  defaultFormatFor,
  formatCell,
  isDefaultFormat,
  type ColumnFormat,
} from "../lib/cellFormat";
import { hasTextSelection } from "../lib/textSelection";
import { ColumnFormatPopover } from "./ColumnFormatPopover";
import { MessageList } from "./MessageList";
import { ColumnDetail, RecordDetail, type ColumnAggregates } from "./ResultsDetail";
import type {
  EstimatedPlanResult,
  ExecuteQueryResult,
  ResultSetPayload,
} from "../types";

interface ResultsPaneProps {
  isRunning: boolean;
  runningStartedAt: number | null;
  result: ExecuteQueryResult | null;
  plan: EstimatedPlanResult | null;
  error: string | null;
  onJumpToLine: (lineNumber: number) => void;
  /** Separates one tab's column formats from another's. */
  formatScope: string;
  columnFormats: Record<string, ColumnFormat>;
  onColumnFormatChange: (key: string, format: ColumnFormat) => void;
  /** Show every result set in one scrolling view instead of a tab each. */
  stackResults: boolean;
  /** Show messages between the result sets, where the server sent them. */
  inlineMessages: boolean;
  /** A panel for the selected column (beside the grid) or the selected row (below it). */
  detail?: "column" | "record" | null;
}

/** A rectangle of cells, from where the drag started to where it is now (visible row and column indexes). */
interface CellRange {
  anchorRow: number;
  anchorCol: number;
  row: number;
  col: number;
}

function rangeBounds(range: CellRange) {
  return {
    top: Math.min(range.anchorRow, range.row),
    bottom: Math.max(range.anchorRow, range.row),
    left: Math.min(range.anchorCol, range.col),
    right: Math.max(range.anchorCol, range.col),
  };
}

interface SelectedCellInfo {
  colIndex: number;
  colName: string;
  dataTypeName: string;
  rowNum: number;
  value: CellValue;
}

const ROW_HEIGHT = 28;
const GUTTER_WIDTH = 56;
const DEFAULT_COL_WIDTH = 165;
const MIN_COL_WIDTH = 70;
const MAX_COL_WIDTH = 720;
/** Header plus a horizontal scrollbar. */
const GRID_CHROME_HEIGHT = 54;
/** Room for the "0 rows" text. */
const EMPTY_GRID_ROWS = 2;
const MIN_STACKED_GRID_HEIGHT = 180;
const NO_ROWS: CellValue[][] = [];
const NO_SELECTED_ROWS = new Set<number>();
const FORMAT_OPEN_DELAY_MS = 250;
const FORMAT_CLOSE_DELAY_MS = 200;

function estimateColumnWidth(name: string, typeName: string): number {
  const lower = typeName.toLowerCase();
  if (lower === "bit" || lower === "tinyint") return 88;
  if (lower === "int" || lower === "smallint" || lower === "bigint") return 115;
  if (lower === "uniqueidentifier") return 275;
  if (lower.includes("datetime")) return 210;
  if (lower === "date") return 115;
  return Math.min(280, Math.max(120, name.length * 9 + 44));
}

function formatLiveDuration(ms: number): string {
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}

function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return String(val);
  if (Number.isInteger(val)) return val.toLocaleString();
  return val.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function computeColumnAggregates(
  rows: CellValue[][],
  colIndex: number,
  colName: string,
  scopeLabel: string
): ColumnAggregates {
  let nonNull = 0;
  const distinctSet = new Set<string>();
  let numericCount = 0;
  let allNonNullNumeric = true;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (let i = 0; i < rows.length; i++) {
    const val = rows[i][colIndex];
    if (val === null || val === undefined) continue;
    nonNull++;
    const str = String(val);
    distinctSet.add(str);

    if (allNonNullNumeric) {
      if (typeof val === "number" && Number.isFinite(val)) {
        numericCount++;
        sum += val;
        if (val < min) min = val;
        if (val > max) max = val;
      } else if (
        typeof val === "string" &&
        val.trim() !== "" &&
        /^-?\d+(\.\d+)?$/.test(val.trim())
      ) {
        const parsed = Number(val.trim());
        if (Number.isFinite(parsed)) {
          numericCount++;
          sum += parsed;
          if (parsed < min) min = parsed;
          if (parsed > max) max = parsed;
        } else {
          allNonNullNumeric = false;
        }
      } else {
        allNonNullNumeric = false;
      }
    }
  }

  const hasNumeric = allNonNullNumeric && numericCount > 0;
  return {
    colName,
    scopeLabel,
    count: rows.length,
    nonNull,
    distinct: distinctSet.size,
    sum: hasNumeric ? sum : null,
    avg: hasNumeric ? sum / numericCount : null,
    min: hasNumeric ? min : null,
    max: hasNumeric ? max : null,
  };
}

// Keyed by name and type, so a format survives re-running the query; the counter separates duplicate names
function formatKeysOf(resultSet: ResultSetPayload, index: number, formatScope: string): string[] {
  const seen = new Map<string, number>();
  return resultSet.columns.map((col) => {
    const base = `${formatScope}|rs_${index}|${col.name}|${col.dataTypeName}`;
    const nth = seen.get(base) ?? 0;
    seen.set(base, nth + 1);
    return `${base}|${nth}`;
  });
}

interface VirtualGridProps {
  /** A row chosen outside the grid, to scroll into view. */
  revealRow: number | null;
  /** Position in the result, to tell stacked grids apart. */
  index: number;
  resultSet: ResultSetPayload;
  /** Shares the pane with other grids, so take no more height than the rows need. */
  stacked: boolean;
  /** Stacked and the one that copy, export and the footer apply to. */
  highlighted: boolean;
  onFocus: (index: number) => void;
  globalFilter: string;
  selectedRowIndices: Set<number>;
  onRowGutterClick: (rowIndex: number, e: React.MouseEvent) => void;
  onToggleSelectAll: (visibleCount: number) => void;
  onVisibleRowsChange: (index: number, rows: CellValue[][]) => void;
  onSelectCell: (info: SelectedCellInfo) => void;
  onInspectCell: (info: SelectedCellInfo) => void;
  cellRange: CellRange | null;
  onCellRangeChange: (range: CellRange) => void;
  formatScope: string;
  columnFormats: Record<string, ColumnFormat>;
  onColumnFormatChange: (key: string, format: ColumnFormat) => void;
}

function VirtualResultGrid({
  revealRow,
  index,
  resultSet,
  stacked,
  highlighted,
  onFocus,
  globalFilter,
  selectedRowIndices,
  onRowGutterClick,
  onToggleSelectAll,
  onVisibleRowsChange,
  onSelectCell,
  onInspectCell,
  cellRange,
  onCellRangeChange,
  formatScope,
  columnFormats,
  onColumnFormatChange,
}: VirtualGridProps) {
  const formatKeys = useMemo(
    () => formatKeysOf(resultSet, index, formatScope),
    [resultSet, index, formatScope]
  );

  const formats = useMemo(
    () =>
      resultSet.columns.map(
        (col, i) => columnFormats[formatKeys[i]] ?? defaultFormatFor(col.dataTypeName)
      ),
    [resultSet, columnFormats, formatKeys]
  );

  const [sorting, setSorting] = useState<SortingState>([]);
  const [colWidths, setColWidths] = useState<number[]>(() =>
    resultSet.columns.map((c) => estimateColumnWidth(c.name, c.dataTypeName))
  );
  const [resizingCol, setResizingCol] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [formatMenu, setFormatMenu] = useState<{
    colIndex: number;
    anchor: DOMRect;
  } | null>(null);
  const formatMenuTimer = useRef<number | undefined>(undefined);

  const scheduleFormatMenu = (next: typeof formatMenu) => {
    window.clearTimeout(formatMenuTimer.current);
    formatMenuTimer.current = window.setTimeout(
      () => setFormatMenu(next),
      next ? FORMAT_OPEN_DELAY_MS : FORMAT_CLOSE_DELAY_MS
    );
  };
  const closeFormatMenu = () => {
    window.clearTimeout(formatMenuTimer.current);
    setFormatMenu(null);
  };
  useEffect(() => () => window.clearTimeout(formatMenuTimer.current), []);

  // Dragging over cells extends the range until the button is released, wherever that happens
  const isDraggingCells = useRef(false);
  useEffect(() => {
    const stop = () => {
      isDraggingCells.current = false;
    };
    window.addEventListener("mouseup", stop);
    return () => window.removeEventListener("mouseup", stop);
  }, []);

  useEffect(() => {
    closeFormatMenu();
    setSorting([]);
    setColWidths(
      resultSet.columns.map((c) => estimateColumnWidth(c.name, c.dataTypeName))
    );
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
  }, [resultSet]);

  const totalWidth = useMemo(
    () => GUTTER_WIDTH + colWidths.reduce((sum, w) => sum + w, 0),
    [colWidths]
  );

  const columnHelper = useMemo(() => createColumnHelper<CellValue[]>(), []);

  const columns = useMemo(
    () =>
      resultSet.columns.map((col, idx) =>
        columnHelper.accessor((row) => row[idx], {
          id: `col_${idx}`,
          header: () => (
            <div className="flex flex-col min-w-0 leading-tight">
              <span className="truncate font-semibold text-ink-100">
                {col.name}
              </span>
              <span className="truncate text-[10px] font-mono text-ink-400 font-normal">
                {col.dataTypeName}
              </span>
            </div>
          ),
          sortingFn: (rowA, rowB, columnId) => {
            const a = rowA.getValue<CellValue>(columnId);
            const b = rowB.getValue<CellValue>(columnId);
            if (a === b) return 0;
            if (a === null || a === undefined) return -1;
            if (b === null || b === undefined) return 1;
            if (typeof a === "number" && typeof b === "number") return a - b;
            return String(a).localeCompare(String(b), undefined, {
              numeric: true,
              sensitivity: "base",
            });
          },
        })
      ),
    [resultSet.columns, columnHelper]
  );

  const table = useReactTable({
    data: resultSet.rows,
    columns,
    state: {
      sorting,
      globalFilter,
    },
    onSortingChange: setSorting,
    globalFilterFn: (row, _columnId, filterValue) => {
      const needle = String(filterValue).toLowerCase();
      if (!needle) return true;
      return row.original.some(
        (cell) => cell !== null && String(cell).toLowerCase().includes(needle)
      );
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const { rows } = table.getRowModel();

  useEffect(() => {
    onVisibleRowsChange(index, rows.map((r) => r.original));
  }, [index, rows, onVisibleRowsChange]);

  const startColumnResize = (colIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    closeFormatMenu();
    const startX = e.clientX;
    const startW = colWidths[colIdx] ?? DEFAULT_COL_WIDTH;
    setResizingCol(colIdx);

    const onMove = (ev: MouseEvent) => {
      const nextW = Math.max(
        MIN_COL_WIDTH,
        Math.min(MAX_COL_WIDTH, startW + (ev.clientX - startX))
      );
      setColWidths((prev) => {
        const copy = [...prev];
        copy[colIdx] = nextW;
        return copy;
      });
    };

    const onUp = () => {
      setResizingCol(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const autoFitColumn = (colIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const col = resultSet.columns[colIdx];
    if (!col) return;
    let maxChars = Math.max(col.name.length, col.dataTypeName.length);
    const sampleLimit = Math.min(rows.length, 250);
    for (let i = 0; i < sampleLimit; i++) {
      const val = rows[i].original[colIdx];
      if (val !== null && val !== undefined) {
        maxChars = Math.max(maxChars, formatCell(val, formats[colIdx]).length);
      }
    }
    const fitted = Math.max(
      MIN_COL_WIDTH,
      Math.min(MAX_COL_WIDTH, Math.round(maxChars * 7.8 + 36))
    );
    setColWidths((prev) => {
      const copy = [...prev];
      copy[colIdx] = fitted;
      return copy;
    });
  };

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 16,
  });

  useEffect(() => {
    if (revealRow !== null) rowVirtualizer.scrollToIndex(revealRow);
  }, [revealRow, rowVirtualizer]);

  const virtualRows = rowVirtualizer.getVirtualItems();
  const selection = cellRange ? rangeBounds(cellRange) : null;
  const openFormat = formatMenu ? formats[formatMenu.colIndex] : null;
  const fullHeight = GRID_CHROME_HEIGHT + Math.max(rows.length, EMPTY_GRID_ROWS) * ROW_HEIGHT;

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={`Result set ${index + 1}`}
      onScroll={closeFormatMenu}
      onMouseDownCapture={() => onFocus(index)}
      onFocusCapture={() => onFocus(index)}
      style={
        stacked
          ? { minHeight: Math.min(fullHeight, MIN_STACKED_GRID_HEIGHT), maxHeight: fullHeight }
          : undefined
      }
      className={`flex-1 overflow-auto bg-surface-950 relative ${
        stacked ? "border-l-2 border-b border-b-border-strong" : "min-h-0"
      } ${stacked ? (highlighted ? "border-l-sky-500" : "border-l-transparent") : ""}`}
    >
      <div style={{ width: `${totalWidth}px`, minWidth: "100%" }}>
        {/* Sticky Column Header with Draggable Resizers */}
        <div className="sticky top-0 z-10 flex bg-surface-900 border-b border-border-strong select-none">
          <button
            type="button"
            onClick={() => onToggleSelectAll(rows.length)}
            title="Select / deselect all visible rows"
            style={{ width: `${GUTTER_WIDTH}px` }}
            className="shrink-0 px-2 py-1.5 text-right font-mono text-[11px] text-ink-400 hover:text-ink-100 hover:bg-surface-850 border-r border-border-subtle flex items-center justify-end transition-colors"
          >
            #
          </button>
          {table.getHeaderGroups().map((hg) =>
            hg.headers.map((header, idx) => {
              const sorted = header.column.getIsSorted();
              const format = formats[idx];
              return (
                <div
                  key={header.id}
                  style={{ width: `${colWidths[idx] ?? DEFAULT_COL_WIDTH}px` }}
                  onMouseEnter={(e) => {
                    if (format && resizingCol === null) {
                      scheduleFormatMenu({
                        colIndex: idx,
                        anchor: e.currentTarget.getBoundingClientRect(),
                      });
                    }
                  }}
                  onMouseLeave={() => scheduleFormatMenu(null)}
                  className="relative shrink-0 border-r border-border-subtle flex items-stretch"
                >
                  <button
                    type="button"
                    onClick={header.column.getToggleSortingHandler()}
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-left text-xs hover:bg-surface-850 flex items-center justify-between gap-1.5 transition-colors"
                  >
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext()
                    )}
                    {format && !isDefaultFormat(format) && (
                      <SlidersHorizontal
                        aria-label="Display format applied"
                        className="w-3 h-3 text-sky-400 shrink-0 ml-auto"
                      />
                    )}
                    {sorted === "asc" ? (
                      <ArrowUp className="w-3 h-3 text-sky-400 shrink-0" />
                    ) : sorted === "desc" ? (
                      <ArrowDown className="w-3 h-3 text-sky-400 shrink-0" />
                    ) : null}
                  </button>
                  <div
                    onMouseDown={(e) => startColumnResize(idx, e)}
                    onDoubleClick={(e) => autoFitColumn(idx, e)}
                    data-resizing={resizingCol === idx ? "true" : "false"}
                    title="Drag to resize column • Double-click to auto-fit"
                    className="col-resizer"
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Virtualized Rows Canvas */}
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-ink-400">
            {resultSet.rows.length === 0
              ? "Query returned 0 rows."
              : "No rows match the current filter."}
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: "relative",
            }}
          >
            {virtualRows.map((vRow) => {
              const row = rows[vRow.index];
              const isStriped = vRow.index % 2 === 1;
              const isRowSelected = selectedRowIndices.has(vRow.index);
              return (
                <div
                  key={row.id}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`flex items-center border-b border-border-subtle/60 hover:bg-sky-500/10 ${
                    isRowSelected
                      ? "bg-sky-500/15"
                      : isStriped
                        ? "bg-surface-900/40"
                        : "bg-surface-950"
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => onRowGutterClick(vRow.index, e)}
                    title="Click to select row (Shift+Click range, Ctrl+Click multi)"
                    style={{ width: `${GUTTER_WIDTH}px` }}
                    className={`shrink-0 h-full px-2 flex items-center justify-end font-mono text-[11px] border-r border-border-subtle select-none transition-colors ${
                      isRowSelected
                        ? "bg-sky-500/25 text-sky-200 font-semibold"
                        : "text-ink-500 hover:text-ink-200"
                    }`}
                  >
                    {vRow.index + 1}
                  </button>
                  {row.getVisibleCells().map((cell, colIdx) => {
                    const isSelected =
                      selection !== null &&
                      vRow.index >= selection.top &&
                      vRow.index <= selection.bottom &&
                      colIdx >= selection.left &&
                      colIdx <= selection.right;
                    const format = formats[colIdx];
                    const isFormattedNumber =
                      format?.kind === "number" && !isDefaultFormat(format);
                    const colMeta = resultSet.columns[colIdx];
                    const cellInfo: SelectedCellInfo = {
                      colIndex: colIdx,
                      colName: colMeta?.name ?? "",
                      dataTypeName: colMeta?.dataTypeName ?? "nvarchar",
                      rowNum: vRow.index + 1,
                      value: cell.getValue() as CellValue,
                    };

                    return (
                      <div
                        key={cell.id}
                        style={{
                          width: `${colWidths[colIdx] ?? DEFAULT_COL_WIDTH}px`,
                        }}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          const here = { row: vRow.index, col: colIdx };
                          if (e.shiftKey && cellRange) {
                            onCellRangeChange({ ...cellRange, ...here });
                          } else {
                            onCellRangeChange({
                              ...here,
                              anchorRow: vRow.index,
                              anchorCol: colIdx,
                            });
                            onSelectCell(cellInfo);
                          }
                          isDraggingCells.current = true;
                        }}
                        onMouseEnter={() => {
                          if (isDraggingCells.current && cellRange) {
                            onCellRangeChange({
                              ...cellRange,
                              row: vRow.index,
                              col: colIdx,
                            });
                          }
                        }}
                        onDoubleClick={() => onInspectCell(cellInfo)}
                        className={`shrink-0 h-full px-2.5 flex items-center border-r border-border-subtle/60 overflow-hidden cursor-default select-none ${
                          isFormattedNumber ? "justify-end " : ""
                        }${
                          isSelected
                            ? "ring-1 ring-inset ring-sky-400 bg-sky-500/15"
                            : ""
                        }`}
                      >
                        {cellInfo.value === null || cellInfo.value === undefined ? (
                          <span className="italic text-ink-500 text-[11px]">NULL</span>
                        ) : (
                          <span className="truncate block font-mono text-[12px] text-ink-100">
                            {formatCell(cellInfo.value, format)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {formatMenu && openFormat && (
        <ColumnFormatPopover
          columnName={resultSet.columns[formatMenu.colIndex].name}
          dataTypeName={resultSet.columns[formatMenu.colIndex].dataTypeName}
          anchor={formatMenu.anchor}
          format={openFormat}
          onChange={(next) => onColumnFormatChange(formatKeys[formatMenu.colIndex], next)}
          onMouseEnter={() => window.clearTimeout(formatMenuTimer.current)}
          onMouseLeave={() => scheduleFormatMenu(null)}
        />
      )}
    </div>
  );
}

export function ResultsPane({
  isRunning,
  runningStartedAt,
  result,
  plan,
  error,
  onJumpToLine,
  formatScope,
  columnFormats,
  onColumnFormatChange,
  stackResults,
  inlineMessages,
  detail = null,
}: ResultsPaneProps) {
  // "rs_0" is a result set: the open tab, or the grid last clicked when they are stacked
  const [activeView, setActiveView] = useState<string>("messages");
  const [gridFilter, setGridFilter] = useState("");
  const [selectedCell, setSelectedCell] = useState<SelectedCellInfo | null>(null);
  const [inspectedCell, setInspectedCell] = useState<SelectedCellInfo | null>(null);
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(
    () => new Set()
  );
  const [visibleRowsBySet, setVisibleRowsBySet] = useState<Record<number, CellValue[][]>>({});
  const lastClickedRowRef = useRef<number | null>(null);
  // Selecting rows clears the range and selecting cells replaces the rows as what gets copied
  const [cellRange, setCellRange] = useState<CellRange | null>(null);
  const [revealRow, setRevealRow] = useState<number | null>(null);

  const [liveElapsedMs, setLiveElapsedMs] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedCell, setCopiedCell] = useState(false);

  // Live running query elapsed timer (ticks every 100ms while executing)
  useEffect(() => {
    if (!isRunning || !runningStartedAt) {
      setLiveElapsedMs(0);
      return;
    }
    setLiveElapsedMs(Math.max(0, Date.now() - runningStartedAt));
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Math.max(0, Date.now() - runningStartedAt));
    }, 100);
    return () => window.clearInterval(timer);
  }, [isRunning, runningStartedAt]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedCell(null);
    setSelectedRowIndices(new Set());
    setCellRange(null);
    lastClickedRowRef.current = null;
  }, []);

  const handleVisibleRowsChange = useCallback(
    (index: number, rows: CellValue[][]) =>
      setVisibleRowsBySet((prev) => ({ ...prev, [index]: rows })),
    []
  );

  useEffect(() => {
    clearSelection();
    setRevealRow(null);
    setInspectedCell(null);
    setGridFilter("");
    // Let go of the rows of result sets the new result does not have
    const count = result?.resultSets.length ?? 0;
    setVisibleRowsBySet((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([index]) => Number(index) < count))
    );

    if (error) {
      setActiveView("messages");
    } else if (result && result.resultSets.length > 0) {
      setActiveView("rs_0");
    } else if (plan && plan.planXmls.length > 0) {
      setActiveView("plan");
    } else {
      setActiveView("messages");
    }
  }, [result, plan, error, clearSelection]);

  useEffect(() => {
    if (plan && plan.planXmls.length > 0) {
      setActiveView("plan");
    }
  }, [plan]);

  const activeIndex = activeView.startsWith("rs_") ? Number(activeView.slice(3)) : -1;
  const activeResultSet = result?.resultSets[activeIndex] ?? null;
  const visibleRows = visibleRowsBySet[activeIndex] ?? NO_ROWS;
  const isStacked = stackResults && (result?.resultSets.length ?? 0) > 1;

  // Only one grid at a time has a selection. A ref, because a click calls this twice (mouse down, then
  // focus) and the second call must not clear what the first one selected.
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const focusResultSet = useCallback(
    (index: number) => {
      if (activeIndexRef.current === index) return;
      activeIndexRef.current = index;
      clearSelection();
      setActiveView(`rs_${index}`);
    },
    [clearSelection]
  );

  // Row positions mean something else once the grids show other rows
  useEffect(() => setCellRange(null), [gridFilter]);

  /** Messages the server sent after `count` result sets had started. */
  const messagesAfter = (count: number) =>
    inlineMessages && result
      ? result.messages.filter(
          (m) =>
            Math.min(m.afterResultSets ?? result.resultSets.length, result.resultSets.length) === count
        )
      : [];

  const renderInlineMessages = (count: number) => {
    const messages = messagesAfter(count);
    return messages.length === 0 ? null : (
      <div
        role="log"
        aria-label={count === 0 ? "Messages before the results" : `Messages after result set ${count}`}
        className="shrink-0 max-h-40 overflow-auto px-3 py-1.5 font-mono text-xs space-y-0.5 bg-surface-900 border-b border-border-strong"
      >
        <MessageList messages={messages} onJumpToLine={onJumpToLine} />
      </div>
    );
  };

  const errorCount = useMemo(() => {
    const msgErrors =
      result?.messages.filter((m) => m.severity === "error").length ?? 0;
    const planErrors =
      plan?.messages.filter((m) => m.severity === "error").length ?? 0;
    return msgErrors + planErrors + (error ? 1 : 0);
  }, [result, plan, error]);

  const getTargetRows = useCallback((): CellValue[][] => {
    if (selectedRowIndices.size === 0) return visibleRows;
    return Array.from(selectedRowIndices)
      .sort((a, b) => a - b)
      .map((i) => visibleRows[i])
      .filter((r): r is CellValue[] => r !== undefined);
  }, [selectedRowIndices, visibleRows]);

  // Client-side instant column aggregates (selected rows if any, otherwise all visible rows)
  const columnAggregates = useMemo<ColumnAggregates | null>(() => {
    if (!activeResultSet || visibleRows.length === 0) return null;
    if (detail !== "column" && !selectedCell && selectedRowIndices.size === 0) return null;
    const colIdx = selectedCell?.colIndex ?? 0;
    const colMeta = activeResultSet.columns[colIdx];
    if (!colMeta) return null;
    const targetRows = getTargetRows();
    const scope =
      selectedRowIndices.size > 0
        ? `${selectedRowIndices.size} sel`
        : "column";
    return computeColumnAggregates(targetRows, colIdx, colMeta.name, scope);
  }, [activeResultSet, visibleRows, selectedCell, selectedRowIndices, getTargetRows, detail]);

  const detailKeys = useMemo(
    () => (detail && activeResultSet ? formatKeysOf(activeResultSet, activeIndex, formatScope) : []),
    [detail, activeResultSet, activeIndex, formatScope]
  );
  const detailFormats =
    detail && activeResultSet
      ? activeResultSet.columns.map((c, i) => columnFormats[detailKeys[i]] ?? defaultFormatFor(c.dataTypeName))
      : [];
  const detailColumn = selectedCell?.colIndex ?? 0;
  const detailRow = Math.min(
    cellRange?.row ?? selectedRowIndices.values().next().value ?? 0,
    Math.max(0, visibleRows.length - 1)
  );

  const cellInfo = (row: number, col: number): SelectedCellInfo | null => {
    const column = activeResultSet?.columns[col];
    if (!column) return null;
    return { colIndex: col, colName: column.name, dataTypeName: column.dataTypeName, rowNum: row + 1, value: visibleRows[row]?.[col] ?? null };
  };

  const goToRow = (row: number) => {
    const col = cellRange?.col ?? 0;
    setSelectedRowIndices(new Set());
    setCellRange({ anchorRow: row, anchorCol: col, row, col });
    setSelectedCell(cellInfo(row, col));
    setRevealRow(row);
  };

  const handleCopyTsvWithHeaders = useCallback(async () => {
    if (!activeResultSet) return;
    const rows = getTargetRows();
    const text = formatRowsAsTsvWithHeaders(activeResultSet.columns, rows);
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${rows.length.toLocaleString()} row(s) with headers (TSV)`);
  }, [activeResultSet, getTargetRows, showToast]);

  const handleCopyCsv = useCallback(
    async (withHeaders: boolean) => {
      if (!activeResultSet) return;
      let names = activeResultSet.columns.map((c) => c.name);
      let rows = getTargetRows();
      if (cellRange) {
        const { top, bottom, left, right } = rangeBounds(cellRange);
        names = names.slice(left, right + 1);
        rows = visibleRows.slice(top, bottom + 1).map((row) => row.slice(left, right + 1));
      }
      try {
        await navigator.clipboard.writeText(
          formatCellsAsCsv(rows, withHeaders ? names : undefined)
        );
        showToast(
          `Copied ${rows.length.toLocaleString()} row(s) × ${names.length} column(s)${
            withHeaders ? " with headers" : ""
          }`
        );
      } catch (err) {
        showToast(`Copy failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [activeResultSet, cellRange, visibleRows, getTargetRows, showToast]
  );

  const handleCopyMarkdown = useCallback(async () => {
    if (!activeResultSet) return;
    const rows = getTargetRows();
    const text = formatRowsAsMarkdown(activeResultSet.columns, rows);
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${rows.length.toLocaleString()} row(s) as Markdown table`);
  }, [activeResultSet, getTargetRows, showToast]);

  const handleCopySqlInList = useCallback(async () => {
    if (!activeResultSet) return;
    const colIdx = selectedCell?.colIndex ?? 0;
    const col = activeResultSet.columns[colIdx];
    if (!col) return;
    const rows = getTargetRows();
    const text = formatColumnAsSqlInList(rows, colIdx, col.dataTypeName);
    await navigator.clipboard.writeText(text);
    showToast(`Copied [${col.name}] as SQL IN (...) list`);
  }, [activeResultSet, selectedCell, getTargetRows, showToast]);

  const handleRowGutterClick = useCallback(
    (rowIndex: number, e: React.MouseEvent) => {
      setCellRange(null);
      setSelectedRowIndices((prev) => {
        const next = new Set(prev);
        if (e.shiftKey && lastClickedRowRef.current !== null) {
          const start = Math.min(lastClickedRowRef.current, rowIndex);
          const end = Math.max(lastClickedRowRef.current, rowIndex);
          for (let i = start; i <= end; i++) {
            next.add(i);
          }
        } else if (e.ctrlKey || e.metaKey) {
          if (next.has(rowIndex)) next.delete(rowIndex);
          else next.add(rowIndex);
          lastClickedRowRef.current = rowIndex;
        } else {
          if (next.size === 1 && next.has(rowIndex)) {
            next.clear();
          } else {
            next.clear();
            next.add(rowIndex);
          }
          lastClickedRowRef.current = rowIndex;
        }
        return next;
      });
    },
    []
  );

  const handleToggleSelectAll = useCallback((visibleCount: number) => {
    setCellRange(null);
    setSelectedRowIndices((prev) => {
      if (prev.size === visibleCount && visibleCount > 0) {
        return new Set();
      }
      const next = new Set<number>();
      for (let i = 0; i < visibleCount; i++) next.add(i);
      return next;
    });
  }, []);

  const handleExport = async (format: "csv" | "json") => {
    if (!activeResultSet) return;
    try {
      const res = await exportResultSetToDisk(activeResultSet, format);
      if (res.saved) {
        showToast(
          `Exported ${activeResultSet.rows.length.toLocaleString()} rows to ${res.path}`
        );
      }
    } catch (err) {
      showToast(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleExportSqlPlan = async () => {
    if (!plan || plan.planXmls.length === 0) return;
    try {
      const res = await exportSqlPlanToDisk(plan.planXmls[0]);
      if (res.saved) {
        showToast(`Saved execution plan to ${res.path}`);
      }
    } catch (err) {
      showToast(
        `Save plan failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleCopyCell = async (value: CellValue) => {
    const text = value === null ? "NULL" : String(value);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCell(true);
      window.setTimeout(() => setCopiedCell(false), 1500);
    } catch {
      // Clipboard may be restricted
    }
  };

  const inspectedPretty = useMemo(
    () => (inspectedCell ? detectAndPrettyPrint(inspectedCell.value) : null),
    [inspectedCell]
  );

  const selectedCellPreview = useMemo(
    () => (selectedCell ? detectAndPrettyPrint(selectedCell.value) : null),
    [selectedCell]
  );

  return (
    <section
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "c") return;
        // Leave the keys alone for selected text, for example in the filter box or the cell inspector
        if (!activeResultSet || isRunning || inspectedCell || hasTextSelection()) return;
        const hasSelection = cellRange !== null || selectedRowIndices.size > 0;
        if (!e.shiftKey && !hasSelection) return;
        e.preventDefault();
        void handleCopyCsv(e.shiftKey);
      }}
      className="h-full flex flex-col bg-surface-950 border-t border-border-subtle overflow-hidden focus:outline-none"
    >
      {/* Results Tab Header. It drops labels by its own width: several layouts give it part of the window. The
          container is this bar and not the pane, whose cell inspector is placed against the window. */}
      <div className="@container h-9 px-2 bg-surface-900 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-1 overflow-x-auto">
          {isStacked && result && (
            <button
              type="button"
              onClick={() => activeIndex < 0 && focusResultSet(0)}
              className={`h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeResultSet
                  ? "bg-surface-800 text-ink-50"
                  : "text-ink-400 hover:text-ink-200 hover:bg-surface-850"
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-sky-400" />
              <span>Results</span>
              <span className="font-mono text-[10px] text-ink-400">
                ({result.resultSets.length} sets)
              </span>
            </button>
          )}
          {!isStacked && result?.resultSets.map((rs, idx) => {
            const key = `rs_${idx}`;
            const isActive = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => focusResultSet(idx)}
                className={`h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-surface-800 text-ink-50"
                    : "text-ink-400 hover:text-ink-200 hover:bg-surface-850"
                }`}
              >
                <Table2 className="w-3.5 h-3.5 text-sky-400" />
                <span>
                  Results {result.resultSets.length > 1 ? idx + 1 : ""}
                </span>
                <span className="font-mono text-[10px] text-ink-400">
                  ({rs.rows.length.toLocaleString()}
                  {rs.truncated ? "+" : ""})
                </span>
              </button>
            );
          })}

          {plan && (
            <button
              type="button"
              onClick={() => setActiveView("plan")}
              className={`h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeView === "plan"
                  ? "bg-surface-800 text-ink-50"
                  : "text-ink-400 hover:text-ink-200 hover:bg-surface-850"
              }`}
            >
              <GitBranch className="w-3.5 h-3.5 text-sky-400" />
              <span>Execution Plan</span>
              {plan.statements.some((s) => s.hasMissingIndex) && (
                <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9.5px] font-semibold">
                  IDX
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveView("messages")}
            className={`h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeView === "messages"
                ? "bg-surface-800 text-ink-50"
                : "text-ink-400 hover:text-ink-200 hover:bg-surface-850"
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5 text-ink-300" />
            <span>Messages</span>
            {errorCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-red-500/20 text-red-300 text-[10px] font-semibold">
                {errorCount}
              </span>
            )}
          </button>
        </div>

        {/* Right Controls: Grid Filter, Copy Tools, Export, Timing */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeResultSet && (
            <>
              {selectedRowIndices.size > 0 && (
                <span className="text-[10px] font-mono text-sky-300 px-1.5">
                  {selectedRowIndices.size} sel
                </span>
              )}

              <div className="relative hidden @2xl:block">
                <Search className="w-3 h-3 text-ink-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={gridFilter}
                  onChange={(e) => setGridFilter(e.target.value)}
                  placeholder="Filter rows..."
                  className="h-6 w-32 pl-6 pr-2 rounded bg-surface-950 border border-border-subtle focus:border-sky-500 focus:outline-none text-[11px] text-ink-100 placeholder:text-ink-500"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleCopyTsvWithHeaders()}
                title="Copy selected/visible rows with headers as TSV"
                className="h-6 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
              >
                <Copy className="w-3 h-3 text-sky-400" />
                <span className="hidden @4xl:inline">TSV</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySqlInList()}
                title={`Copy ${selectedCell ? `[${selectedCell.colName}]` : "first column"} values as SQL IN (...) list`}
                className="h-6 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
              >
                <ListFilter className="w-3 h-3 text-teal-400" />
                <span className="hidden @5xl:inline">IN (...)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                title="Copy selected/visible rows as Markdown table"
                className="h-6 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
              >
                <span className="font-mono text-[10px] text-ink-300">MD</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExport("csv")}
                title="Export loaded result set to local CSV file"
                className="h-6 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
              >
                <FileSpreadsheet className="w-3 h-3 text-emerald-400" />
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExport("json")}
                title="Export loaded result set to local JSON file"
                className="h-6 px-2 inline-flex items-center gap-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
              >
                <FileJson className="w-3 h-3 text-amber-400" />
                <span>JSON</span>
              </button>
            </>
          )}

          {activeView === "plan" && plan && plan.planXmls.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportSqlPlan()}
              title="Save .sqlplan file locally (opens in SSMS / Plan Explorer)"
              className="h-6 px-2.5 inline-flex items-center gap-1 rounded bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-[11px] text-sky-200 transition-colors"
            >
              <Download className="w-3 h-3" />
              Save .sqlplan
            </button>
          )}

          {isRunning ? (
            <div className="flex items-center gap-1 text-[11px] font-mono text-sky-300 pl-1 border-l border-border-subtle">
              <Clock className="w-3 h-3 animate-pulse" />
              <span>{formatLiveDuration(liveElapsedMs)}</span>
            </div>
          ) : result || plan ? (
            <div className="flex items-center gap-1 text-[11px] font-mono text-ink-400 pl-1 border-l border-border-subtle">
              <Clock className="w-3 h-3" />
              <span>
                {activeView === "plan" && plan
                  ? plan.elapsedMs
                  : result?.elapsedMs ?? 0}{" "}
                ms
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Toast banner */}
      {toast && (
        <div className="px-3 py-1.5 bg-sky-500/10 border-b border-sky-500/30 text-sky-200 text-[11px] flex items-center gap-1.5 shrink-0">
          <Check className="w-3.5 h-3.5 shrink-0 text-sky-400" />
          <span className="truncate font-mono">{toast}</span>
        </div>
      )}

      {/* Read-Only Guard Banner */}
      {result?.blockedByReadOnlyGuard && (
        <div className="px-3 py-2 bg-amber-500/10 border-b border-amber-500/35 text-amber-200 text-xs flex items-center gap-2 shrink-0">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{result.guardReason}</span>
        </div>
      )}

      {/* Main Content Body */}
      {isRunning ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-ink-300">
          <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
          <span className="text-xs">Executing query against SQL Server...</span>
          <span className="font-mono text-sm font-semibold text-sky-300">
            {formatLiveDuration(liveElapsedMs)}
          </span>
          <span className="text-[11px] text-ink-500">
            Press Ctrl+C or Shift+F5, or click Cancel, to interrupt
          </span>
        </div>
      ) : activeResultSet ? (
        <>
          <div className="flex-1 min-h-0 flex">
            <div className="flex-1 min-w-0 flex flex-col overflow-y-auto">
              {(isStacked || activeIndex === 0) && renderInlineMessages(0)}
              {result?.resultSets.map((rs, idx) => {
                const isActive = idx === activeIndex;
                if (!isStacked && !isActive) return null;
                return (
                  <Fragment key={idx}>
                    <VirtualResultGrid
                      revealRow={isActive ? revealRow : null}
                      index={idx}
                      resultSet={rs}
                      stacked={isStacked}
                      highlighted={isActive}
                      onFocus={focusResultSet}
                      globalFilter={gridFilter}
                      selectedRowIndices={isActive ? selectedRowIndices : NO_SELECTED_ROWS}
                      onRowGutterClick={handleRowGutterClick}
                      onToggleSelectAll={handleToggleSelectAll}
                      onVisibleRowsChange={handleVisibleRowsChange}
                      onSelectCell={setSelectedCell}
                      onInspectCell={setInspectedCell}
                      cellRange={isActive ? cellRange : null}
                      onCellRangeChange={setCellRange}
                      formatScope={formatScope}
                      columnFormats={columnFormats}
                      onColumnFormatChange={onColumnFormatChange}
                    />
                    {renderInlineMessages(idx + 1)}
                  </Fragment>
                );
              })}
            </div>
            {detail === "column" && columnAggregates && activeResultSet.columns[detailColumn] && (
              <ColumnDetail
                column={activeResultSet.columns[detailColumn]}
                stats={columnAggregates}
                format={detailFormats[detailColumn]}
                onFormatChange={(next) => onColumnFormatChange(detailKeys[detailColumn], next)}
              />
            )}
          </div>
          {detail === "record" && (
            <RecordDetail
              columns={activeResultSet.columns}
              formats={detailFormats}
              rows={visibleRows}
              index={detailRow}
              onIndexChange={goToRow}
              onInspect={(col) => setInspectedCell(cellInfo(detailRow, col))}
            />
          )}

          {/* Instant Selection Aggregates + Cell Inspector Footer */}
          {detail !== "record" && (selectedCell || (columnAggregates && !detail)) && (
            <div className="min-h-7 px-3 py-1 bg-surface-900 border-t border-border-subtle flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] shrink-0">
              {/* Left: Selected cell preview */}
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {selectedCell ? (
                  <>
                    <span className="text-ink-400 shrink-0">
                      R{selectedCell.rowNum} •{" "}
                      <strong className="text-ink-200">
                        {selectedCell.colName}
                      </strong>
                      :
                    </span>
                    {selectedCellPreview && selectedCellPreview.kind !== "text" && (
                      <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono text-[9.5px] uppercase shrink-0">
                        {selectedCellPreview.kind}
                      </span>
                    )}
                    <span className="font-mono text-ink-100 truncate max-w-[300px]">
                      {selectedCell.value === null
                        ? "NULL"
                        : String(selectedCell.value)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setInspectedCell(selectedCell)}
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 shrink-0"
                    >
                      {selectedCellPreview?.kind === "json" ? (
                        <Braces className="w-3 h-3" />
                      ) : (
                        <Maximize2 className="w-3 h-3" />
                      )}
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCell(selectedCell.value)}
                      className="inline-flex items-center gap-1 text-ink-300 hover:text-ink-50 shrink-0"
                    >
                      {copiedCell ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </>
                ) : null}
              </div>

              {/* Right: Instant Client-Side Column / Selection Aggregates */}
              {columnAggregates && !detail && (
                <div className="flex items-center gap-2.5 font-mono text-[10.5px] text-ink-300 shrink-0">
                  <span className="inline-flex items-center gap-1 text-ink-400 font-sans">
                    <Sigma className="w-3 h-3 text-sky-400" />
                    {columnAggregates.colName} ({columnAggregates.scopeLabel}):
                  </span>
                  <span>
                    Count{" "}
                    <strong className="text-ink-100">
                      {columnAggregates.count.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    Non-Null{" "}
                    <strong className="text-ink-100">
                      {columnAggregates.nonNull.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    Distinct{" "}
                    <strong className="text-ink-100">
                      {columnAggregates.distinct.toLocaleString()}
                    </strong>
                  </span>
                  {columnAggregates.sum !== null && (
                    <>
                      <span>
                        Sum{" "}
                        <strong className="text-sky-300">
                          {formatCompactNumber(columnAggregates.sum)}
                        </strong>
                      </span>
                      <span>
                        Avg{" "}
                        <strong className="text-sky-300">
                          {formatCompactNumber(columnAggregates.avg!)}
                        </strong>
                      </span>
                      <span>
                        Min{" "}
                        <strong className="text-ink-100">
                          {formatCompactNumber(columnAggregates.min!)}
                        </strong>
                      </span>
                      <span>
                        Max{" "}
                        <strong className="text-ink-100">
                          {formatCompactNumber(columnAggregates.max!)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      ) : activeView === "plan" && plan ? (
        <div className="flex-1 overflow-auto p-3 space-y-3">
          {plan.errorMessage ? (
            <div className="p-3 rounded bg-red-500/10 border border-red-500/35 text-red-200 font-mono text-xs whitespace-pre-wrap">
              {plan.errorMessage}
            </div>
          ) : (
            <>
              {plan.statements.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {plan.statements.map((stmt, idx) => (
                    <div
                      key={idx}
                      className="rounded bg-surface-900 border border-border-subtle p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-sky-300">
                          Statement #{idx + 1}{" "}
                          {stmt.statementType ? `(${stmt.statementType})` : ""}
                        </span>
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          {stmt.estimatedSubtreeCost != null && (
                            <span className="px-1.5 py-0.5 rounded bg-surface-850 text-ink-200">
                              Cost: {stmt.estimatedSubtreeCost.toFixed(4)}
                            </span>
                          )}
                          {stmt.estimatedRows != null && (
                            <span className="px-1.5 py-0.5 rounded bg-surface-850 text-ink-300">
                              Est. Rows:{" "}
                              {Math.round(stmt.estimatedRows).toLocaleString()}
                            </span>
                          )}
                          {stmt.hasMissingIndex && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-sans font-semibold text-[10px]">
                              Missing Index Hint
                            </span>
                          )}
                        </div>
                      </div>
                      <pre className="text-[11px] font-mono text-ink-300 bg-surface-950 rounded p-2 max-h-20 overflow-auto whitespace-pre-wrap">
                        {stmt.statementText}
                      </pre>
                    </div>
                  ))}
                </div>
              )}

              {plan.planXmls.map((xml, idx) => (
                <div
                  key={idx}
                  className="rounded bg-surface-900 border border-border-subtle overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-surface-850 border-b border-border-subtle flex items-center justify-between text-[11px] text-ink-300">
                    <span className="font-mono">Showplan XML #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(xml);
                        showToast("Copied Showplan XML to clipboard");
                      }}
                      className="inline-flex items-center gap-1 hover:text-ink-50"
                    >
                      <Copy className="w-3 h-3" /> Copy XML
                    </button>
                  </div>
                  <pre className="p-3 text-[11px] font-mono text-ink-200 overflow-auto max-h-80 whitespace-pre">
                    {prettyPrintXml(xml)}
                  </pre>
                </div>
              ))}
            </>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-3 font-mono text-xs space-y-1.5">
          {error && (
            <div className="flex items-start gap-2 text-red-300 bg-red-500/10 border border-red-500/30 rounded p-2.5">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span className="whitespace-pre-wrap break-words">{error}</span>
            </div>
          )}

          {result && result.messages.length > 0 ? (
            <MessageList messages={result.messages} onJumpToLine={onJumpToLine} />
          ) : !error ? (
            <div className="h-full flex items-center justify-center text-ink-500 font-sans text-xs">
              Execute a T-SQL query (F5 / Ctrl+Enter), inspect an Estimated Plan
              (Ctrl+L), or press Ctrl+Shift+P for every command and the DBA snippets.
            </div>
          ) : null}
        </div>
      )}

      {/* JSON / XML / Long Cell Pretty-Printer Modal */}
      {inspectedCell && inspectedPretty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-3xl max-h-[80vh] rounded-lg bg-surface-900 border border-border-strong shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-surface-850 border-b border-border-subtle flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <Braces className="w-4 h-4 text-sky-400" />
                <span className="font-semibold text-ink-50">
                  Row {inspectedCell.rowNum} • {inspectedCell.colName}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-surface-800 text-sky-300 font-mono text-[10px] uppercase">
                  {inspectedPretty.kind}
                </span>
                <span className="text-ink-400 font-mono text-[11px]">
                  ({inspectedCell.dataTypeName})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(inspectedPretty.formatted);
                    showToast("Copied formatted cell value");
                  }}
                  className="h-7 px-2.5 inline-flex items-center gap-1 rounded bg-surface-800 hover:bg-surface-750 border border-border-strong text-xs text-ink-100"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Formatted
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedCell(null)}
                  className="p-1 rounded hover:bg-surface-750 text-ink-400 hover:text-ink-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-4 font-mono text-xs text-ink-100 bg-surface-950 whitespace-pre-wrap break-all leading-relaxed">
              {inspectedPretty.formatted}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}
