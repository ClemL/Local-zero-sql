import type { CellValue } from "./export";

/** What a date/time column shows. Everything is on by default, which leaves the value as returned. */
export interface DateTimeFormat {
  kind: "datetime";
  date: boolean;
  time: boolean;
  seconds: boolean;
  ms: boolean;
}

export type NumberStyle = "raw" | "fixed" | "currency" | "scientific" | "integer";

export interface NumberFormat {
  kind: "number";
  style: NumberStyle;
  /** Digits after the point, for the fixed and scientific styles. */
  decimals: number;
  thousands: boolean;
}

export type ColumnFormat = DateTimeFormat | NumberFormat;

export const MAX_DECIMALS = 10;

const DATETIME_TYPES = new Set(["datetime", "datetime2", "smalldatetime", "datetimeoffset", "time"]);
const NUMBER_TYPES = new Set([
  "tinyint",
  "smallint",
  "int",
  "bigint",
  "decimal",
  "numeric",
  "float",
  "real",
  "money",
  "smallmoney",
]);

/** The starting format for a column type, or null when the type has no display options. */
export function defaultFormatFor(dataTypeName: string): ColumnFormat | null {
  const type = dataTypeName.toLowerCase();
  if (DATETIME_TYPES.has(type)) {
    return { kind: "datetime", date: true, time: true, seconds: true, ms: true };
  }
  if (NUMBER_TYPES.has(type)) {
    return { kind: "number", style: "raw", decimals: 2, thousands: false };
  }
  return null;
}

export function isDefaultFormat(format: ColumnFormat): boolean {
  return format.kind === "datetime"
    ? format.date && format.time && format.seconds && format.ms
    : format.style === "raw" && !format.thousands;
}

/** Text to show for a value. Sorting, filtering, copying and exporting use the value itself. */
export function formatCell(value: CellValue, format: ColumnFormat | null): string {
  const raw = String(value);
  if (!format || isDefaultFormat(format)) return raw;
  return format.kind === "datetime" ? formatDateTime(raw, format) : formatNumber(raw, format);
}

// The sidecar sends "2026-12-22 14:05:09.4418213", with " -05:00" for datetimeoffset and no date for time.
const DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2} )?(\d{2}:\d{2})(:\d{2})(\.\d+)?( [+-]\d{2}:\d{2})?$/;

function formatDateTime(raw: string, format: DateTimeFormat): string {
  const match = DATETIME_PATTERN.exec(raw);
  if (!match) return raw;
  const [, date, hoursMinutes, seconds, fraction = "", offset = ""] = match;
  if (date && !format.time) return date.trim();

  let text = hoursMinutes;
  if (format.seconds) text += seconds + (format.ms ? fraction : "");
  return (date && format.date ? date : "") + text + offset;
}

interface DecimalParts {
  negative: boolean;
  int: string;
  frac: string;
}

/**
 * Splits a number into digits. decimal and large bigint values arrive as strings with more digits than a
 * JavaScript number holds, so nothing here converts to one.
 */
function parseDecimal(raw: string): DecimalParts | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(raw.trim());
  if (!match) return null;
  const [, sign, intDigits, fracDigits = "", exponentText = "0"] = match;
  const digits = intDigits + fracDigits;
  const point = intDigits.length + Number(exponentText);
  const int = point > 0 ? digits.slice(0, point).padEnd(point, "0") : "";
  const frac = point >= 0 ? digits.slice(point) : "0".repeat(-point) + digits;
  return { negative: sign === "-", int: int.replace(/^0+(?=\d)/, "") || "0", frac };
}

/** Rounds half away from zero, as T-SQL ROUND does. */
function roundTo({ negative, int, frac }: DecimalParts, decimals: number): DecimalParts {
  const kept = int + frac.slice(0, decimals).padEnd(decimals, "0");
  const roundUp = (frac[decimals] ?? "0") >= "5";
  const digits = (BigInt(kept) + (roundUp ? 1n : 0n)).toString().padStart(decimals + 1, "0");
  const split = digits.length - decimals;
  return {
    negative: negative && /[1-9]/.test(digits),
    int: digits.slice(0, split),
    frac: digits.slice(split),
  };
}

function toScientific({ negative, int, frac }: DecimalParts, decimals: number): string {
  const all = int + frac;
  const first = all.search(/[1-9]/);
  const significant = first < 0 ? "0" : all.slice(first);
  let exponent = first < 0 ? 0 : int.length - 1 - first;
  const mantissa = roundTo(
    { negative, int: significant[0], frac: significant.slice(1) },
    decimals
  );
  if (mantissa.int === "10") {
    mantissa.int = "1";
    exponent += 1;
  }
  const digits = mantissa.int + (decimals > 0 ? `.${mantissa.frac}` : "");
  const power = String(Math.abs(exponent)).padStart(2, "0");
  return `${mantissa.negative ? "-" : ""}${digits}E${exponent < 0 ? "-" : "+"}${power}`;
}

function formatNumber(raw: string, format: NumberFormat): string {
  const parsed = parseDecimal(raw);
  if (!parsed) return raw; // NaN and Infinity
  if (format.style === "scientific") return toScientific(parsed, format.decimals);

  const parts =
    format.style === "raw"
      ? parsed
      : roundTo(
          parsed,
          format.style === "integer" ? 0 : format.style === "currency" ? 2 : format.decimals
        );
  const int = format.thousands ? parts.int.replace(/\B(?=(\d{3})+$)/g, ",") : parts.int;
  const sign = parts.negative ? "-" : "";
  const symbol = format.style === "currency" ? "$" : "";
  return `${sign}${symbol}${int}${parts.frac ? `.${parts.frac}` : ""}`;
}
