import { expect, test } from "@playwright/test";
import {
  defaultFormatFor,
  formatCell,
  type DateTimeFormat,
  type NumberFormat,
} from "../../src/lib/cellFormat";

const number = (over: Partial<NumberFormat>): NumberFormat => ({
  kind: "number",
  style: "raw",
  decimals: 2,
  thousands: false,
  ...over,
});
const dateTime = (over: Partial<DateTimeFormat>): DateTimeFormat => ({
  kind: "datetime",
  date: true,
  time: true,
  seconds: true,
  ms: true,
  ...over,
});

test("numbers", () => {
  const cases: [string | number, Partial<NumberFormat>, string][] = [
    [1234567.5, { thousands: true }, "1,234,567.5"],
    ["1234.5", { style: "fixed" }, "1234.50"],
    ["-0.004", { style: "fixed" }, "0.00"],
    ["1.005", { style: "fixed" }, "1.01"],
    ["999.995", { style: "currency", thousands: true }, "$1,000.00"],
    ["-1234.5", { style: "currency", thousands: true }, "-$1,234.50"],
    ["2.5", { style: "integer" }, "3"],
    ["-2.5", { style: "integer" }, "-3"],
    ["0.4", { style: "integer" }, "0"],
    [1234.5, { style: "scientific" }, "1.23E+03"],
    ["9.999", { style: "scientific" }, "1.00E+01"],
    ["-0.00012345", { style: "scientific", decimals: 3 }, "-1.235E-04"],
    [0, { style: "scientific" }, "0.00E+00"],
    [1e-7, { style: "fixed", decimals: 8 }, "0.00000010"],
    [1.5e21, { style: "integer", thousands: true }, "1,500,000,000,000,000,000,000"],
    // More digits than a JavaScript number holds
    ["12345678901234567890123456789012345.678", { style: "fixed", thousands: true }, "12,345,678,901,234,567,890,123,456,789,012,345.68"],
    ["NaN", { style: "fixed" }, "NaN"],
  ];
  for (const [value, format, expected] of cases) {
    expect(formatCell(value, number(format)), `${value} ${JSON.stringify(format)}`).toBe(expected);
  }
});

test("dates and times", () => {
  const full = "2026-12-22 14:05:09.4418213";
  expect(formatCell(full, dateTime({}))).toBe(full);
  expect(formatCell(full, dateTime({ ms: false }))).toBe("2026-12-22 14:05:09");
  expect(formatCell(full, dateTime({ seconds: false }))).toBe("2026-12-22 14:05");
  expect(formatCell(full, dateTime({ time: false }))).toBe("2026-12-22");
  expect(formatCell(full, dateTime({ date: false, ms: false }))).toBe("14:05:09");
  expect(formatCell("2026-12-22 14:05:09.000 -05:00", dateTime({ ms: false }))).toBe("2026-12-22 14:05:09 -05:00");
  expect(formatCell("14:05:09", dateTime({ seconds: false }))).toBe("14:05");
});

test("only date/time and numeric types have options", () => {
  for (const type of ["datetime", "datetime2", "smalldatetime", "datetimeoffset", "time"]) {
    expect(defaultFormatFor(type)?.kind, type).toBe("datetime");
  }
  for (const type of ["int", "bigint", "decimal", "float", "money"]) {
    expect(defaultFormatFor(type)?.kind, type).toBe("number");
  }
  for (const type of ["date", "bit", "nvarchar", "uniqueidentifier"]) {
    expect(defaultFormatFor(type), type).toBeNull();
  }
});
