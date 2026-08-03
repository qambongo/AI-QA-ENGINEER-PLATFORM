/**
 * Test-case file parser (spec §5.4): .xlsx / .csv / .yaml / .json → validated
 * TestCaseImport rows. Every row is validated against the required-field
 * schema; failures are reported per row with a plain-language reason so the
 * user can fix the source file (spec §12: no unexplained magic).
 */
import Papa from "papaparse";
import { parse as parseYaml } from "yaml";
import { testCaseImportSchema, type TestCaseImport } from "./schemas";
import type { TestStep } from "./types";

export type ImportFormat = "xlsx" | "csv" | "yaml" | "json";

export interface RowError {
  row: number; // 1-based row/entry number in the source file
  message: string;
}

export interface ParseResult {
  ok: TestCaseImport[];
  errors: RowError[];
}

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB upload cap (spec §9: validate uploads)
const MAX_ROWS = 5000;

export function detectFormat(filename: string): ImportFormat | null {
  const ext = filename.toLowerCase().split(".").pop();
  switch (ext) {
    case "xlsx":
      return "xlsx";
    case "csv":
      return "csv";
    case "yaml":
    case "yml":
      return "yaml";
    case "json":
      return "json";
    default:
      return null;
  }
}

export async function parseTestCaseFile(buffer: Buffer, format: ImportFormat): Promise<ParseResult> {
  if (buffer.length > MAX_FILE_BYTES) {
    return { ok: [], errors: [{ row: 0, message: "File exceeds the 10 MB limit" }] };
  }
  switch (format) {
    case "csv":
      return parseCsv(buffer.toString("utf8"));
    case "yaml":
      return validateRows(asArray(parseYaml(buffer.toString("utf8"))));
    case "json":
      return validateRows(asArray(JSON.parse(buffer.toString("utf8"))));
    case "xlsx":
      return parseXlsx(buffer);
  }
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).test_cases)) {
    return (value as Record<string, unknown[]>).test_cases!;
  }
  return value == null ? [] : [value];
}

function parseCsv(text: string): ParseResult {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, "_"),
  });
  const errors: RowError[] = result.errors.map((e) => ({
    row: (e.row ?? 0) + 1,
    message: `CSV parse error: ${e.message}`,
  }));
  const { ok, errors: rowErrors } = validateRows(result.data);
  return { ok, errors: [...errors, ...rowErrors] };
}

async function parseXlsx(buffer: Buffer): Promise<ParseResult> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { ok: [], errors: [{ row: 0, message: "Workbook has no worksheets" }] };

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell((cell, col) => {
    headers[col] = String(cell.value ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  });

  const rows: Record<string, unknown>[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const record: Record<string, unknown> = {};
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const key = headers[col];
      if (key) record[key] = typeof cell.value === "object" && cell.value !== null && "text" in (cell.value as object)
        ? (cell.value as { text: string }).text
        : cell.value;
    });
    if (Object.keys(record).length > 0) rows.push(record);
  });

  return validateRows(rows);
}

/**
 * Normalize a raw row: coerce values to strings and turn `steps` into
 * the canonical TestStep[] shape. Accepted step inputs:
 *  - already-structured array of {order, action, data?}
 *  - array of strings
 *  - newline- or semicolon-separated string ("Step 1\nStep 2")
 */
export function normalizeRow(raw: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (v == null ? "" : String(v).trim());
  return {
    id: str(raw.id),
    module: str(raw.module),
    title: str(raw.title),
    description: str(raw.description),
    preconditions: str(raw.preconditions),
    steps: normalizeSteps(raw.steps),
    expected_results: str(raw.expected_results ?? raw.expected_result ?? raw.expected),
    priority: normalizePriority(str(raw.priority)),
    role: str(raw.role),
  };
}

function normalizeSteps(value: unknown): TestStep[] {
  if (Array.isArray(value)) {
    return value.map((s, i) => {
      if (s && typeof s === "object") {
        const o = s as Record<string, unknown>;
        return {
          order: typeof o.order === "number" ? o.order : i + 1,
          action: String(o.action ?? o.step ?? "").trim(),
          ...(o.data != null ? { data: String(o.data) } : {}),
        };
      }
      return { order: i + 1, action: String(s).trim() };
    });
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\r?\n|;/)
      .map((s) => s.replace(/^\s*\d+[.)]\s*/, "").trim())
      .filter(Boolean)
      .map((action, i) => ({ order: i + 1, action }));
  }
  return [];
}

function normalizePriority(value: string): string {
  const t = value.toLowerCase();
  if (t === "low") return "Low";
  if (t === "medium" || t === "med") return "Medium";
  if (t === "high") return "High";
  if (t === "critical" || t === "blocker") return "Critical";
  return value; // let schema validation report it
}

function validateRows(rows: unknown[]): ParseResult {
  if (rows.length > MAX_ROWS) {
    return { ok: [], errors: [{ row: 0, message: `File has ${rows.length} rows; maximum is ${MAX_ROWS}` }] };
  }
  const ok: TestCaseImport[] = [];
  const errors: RowError[] = [];
  const seenIds = new Set<string>();

  rows.forEach((raw, i) => {
    const rowNum = i + 1;
    if (!raw || typeof raw !== "object") {
      errors.push({ row: rowNum, message: "Row is not an object" });
      return;
    }
    const normalized = normalizeRow(raw as Record<string, unknown>);
    const parsed = testCaseImportSchema.safeParse(normalized);
    if (!parsed.success) {
      errors.push({
        row: rowNum,
        message: parsed.error.errors
          .map((e) => `${e.path.join(".") || "row"}: ${friendly(e.message)}`)
          .join("; "),
      });
      return;
    }
    if (seenIds.has(parsed.data.id)) {
      errors.push({ row: rowNum, message: `Duplicate test case id "${parsed.data.id}" in file` });
      return;
    }
    seenIds.add(parsed.data.id);
    ok.push(parsed.data);
  });

  return { ok, errors };
}

function friendly(msg: string): string {
  if (msg === "Required") return "field is missing";
  if (msg.startsWith("String must contain at least 1 character")) return "field is empty";
  if (msg.startsWith("Array must contain at least 1 element")) return "at least one step is required";
  return msg;
}
