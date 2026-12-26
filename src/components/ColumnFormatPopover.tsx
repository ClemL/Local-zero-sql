import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  MAX_DECIMALS,
  defaultFormatFor,
  isDefaultFormat,
  type ColumnFormat,
  type DateTimeFormat,
  type NumberFormat,
  type NumberStyle,
} from "../lib/cellFormat";

interface ColumnFormatPopoverProps {
  columnName: string;
  dataTypeName: string;
  /** Header cell the popover belongs to. */
  anchor: DOMRect;
  format: ColumnFormat;
  onChange: (format: ColumnFormat) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

const NUMBER_STYLES: { style: NumberStyle; label: string; example: string }[] = [
  { style: "raw", label: "As returned", example: "1234.5" },
  { style: "fixed", label: "Fixed decimals", example: "1234.50" },
  { style: "currency", label: "US currency", example: "$1,234.50" },
  { style: "scientific", label: "Scientific", example: "1.23E+03" },
  { style: "integer", label: "Rounded to integer", example: "1235" },
];

function Option({
  type = "checkbox",
  checked,
  disabled = false,
  onChange,
  children,
}: {
  type?: "checkbox" | "radio";
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={`flex items-center gap-2 px-2.5 py-1 ${
        disabled ? "opacity-45" : "cursor-pointer hover:bg-surface-800"
      }`}
    >
      <input
        type={type}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="accent-sky-500"
      />
      {children}
    </label>
  );
}

function DateTimeOptions({
  hasDate,
  format,
  onChange,
}: {
  hasDate: boolean;
  format: DateTimeFormat;
  onChange: (format: DateTimeFormat) => void;
}) {
  // Date and time cannot both be off: that would leave every cell empty
  return (
    <>
      {hasDate && (
        <>
          <Option
            checked={format.date}
            disabled={!format.time}
            onChange={() => onChange({ ...format, date: !format.date })}
          >
            Show date
          </Option>
          <Option
            checked={format.time}
            disabled={!format.date}
            onChange={() => onChange({ ...format, time: !format.time })}
          >
            Show time
          </Option>
        </>
      )}
      <Option
        checked={format.seconds}
        disabled={!format.time}
        onChange={() => onChange({ ...format, seconds: !format.seconds })}
      >
        Show seconds
      </Option>
      <Option
        checked={format.ms}
        disabled={!format.time || !format.seconds}
        onChange={() => onChange({ ...format, ms: !format.ms })}
      >
        Show ms
      </Option>
    </>
  );
}

function NumberOptions({
  format,
  onChange,
}: {
  format: NumberFormat;
  onChange: (format: NumberFormat) => void;
}) {
  return (
    <>
      {NUMBER_STYLES.map(({ style, label, example }) => (
        <Option
          key={style}
          type="radio"
          checked={format.style === style}
          onChange={() =>
            onChange({
              ...format,
              style,
              thousands: style === "currency" ? true : format.thousands,
            })
          }
        >
          <span className="flex-1">{label}</span>
          <span className="font-mono text-[10px] text-ink-400">{example}</span>
        </Option>
      ))}
      <div className="mt-1 pt-1 border-t border-border-subtle">
        <Option
          checked={format.thousands && format.style !== "scientific"}
          disabled={format.style === "scientific"}
          onChange={() => onChange({ ...format, thousands: !format.thousands })}
        >
          Thousands commas
        </Option>
        {(format.style === "fixed" || format.style === "scientific") && (
          <label className="flex items-center justify-between gap-2 px-2.5 py-1">
            Decimals
            <input
              type="number"
              min={0}
              max={MAX_DECIMALS}
              value={format.decimals}
              onChange={(e) => {
                const next = Math.trunc(Number(e.target.value));
                onChange({
                  ...format,
                  decimals: Math.min(MAX_DECIMALS, Math.max(0, next || 0)),
                });
              }}
              className="w-14 h-6 px-1.5 rounded bg-surface-950 border border-border-subtle focus:border-sky-500 focus:outline-none font-mono text-[11px]"
            />
          </label>
        )}
      </div>
    </>
  );
}

/** The options a column's type has, for the popover and the column panel. */
export function FormatOptions({
  dataTypeName,
  format,
  onChange,
}: Pick<ColumnFormatPopoverProps, "dataTypeName" | "format" | "onChange">) {
  return format.kind === "datetime" ? (
    <DateTimeOptions hasDate={dataTypeName.toLowerCase() !== "time"} format={format} onChange={onChange} />
  ) : (
    <NumberOptions format={format} onChange={onChange} />
  );
}

/** Display options for one result column, shown while its header is hovered. */
export function ColumnFormatPopover({
  columnName,
  dataTypeName,
  anchor,
  format,
  onChange,
  onMouseEnter,
  onMouseLeave,
}: ColumnFormatPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: anchor.left, top: anchor.bottom });

  // Keep it inside the window: the results pane is often too short to open downward
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const fitsBelow = anchor.bottom + box.height <= window.innerHeight;
    setPosition({
      left: Math.max(4, Math.min(anchor.left, window.innerWidth - box.width - 4)),
      top: fitsBelow ? anchor.bottom : Math.max(4, anchor.top - box.height),
    });
  }, [anchor, format]);

  // Rendered in <body>: the grid scrolls and would clip it
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`Display options for ${columnName}`}
      style={{ position: "fixed", ...position }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="z-40 w-56 rounded-md bg-surface-900 border border-border-strong shadow-xl py-1 text-xs text-ink-100 select-none"
    >
      <div className="px-2.5 pb-1 mb-1 border-b border-border-subtle flex items-center justify-between gap-2 text-[10px] text-ink-400">
        <span className="truncate font-semibold">{columnName || "(no column name)"}</span>
        {!isDefaultFormat(format) && (
          <button
            type="button"
            onClick={() => onChange(defaultFormatFor(dataTypeName) ?? format)}
            className="text-sky-300 hover:text-sky-200 shrink-0"
          >
            Reset
          </button>
        )}
      </div>
      <FormatOptions dataTypeName={dataTypeName} format={format} onChange={onChange} />
    </div>,
    document.body
  );
}
