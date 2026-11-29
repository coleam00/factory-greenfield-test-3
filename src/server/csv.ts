// Bank CSV parsing: rows, dates, money and transaction identity. Pure functions, no IO.

export type CsvRow = { line: number; cells: string[] };

/** A CSV that cannot be split into rows, with the line where the problem starts. */
export class CsvError extends Error {
  constructor(
    readonly line: number,
    problem: string,
  ) {
    super(`line ${line}: ${problem}`);
  }
}

/**
 * Splits CSV text into rows of cells (comma separator, double-quoted fields that may hold commas,
 * newlines and doubled quotes). Accepts LF or CRLF and a leading UTF-8 BOM. Fully empty lines are
 * skipped; each row keeps the 1-based line it starts on. An unterminated quote throws a CsvError.
 */
export function parseCsv(text: string): CsvRow[] {
  if (text.startsWith("\uFEFF")) text = text.slice(1);
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1;
  let rowLine = 1;
  let quoted = false;
  let quoteLine = 0;
  const endRow = () => {
    cells.push(cell);
    if (cells.length > 1 || cells[0] !== "") rows.push({ line: rowLine, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
      quoteLine = line;
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new CsvError(quoteLine, "a quoted field is never closed");
  endRow();
  return rows;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** `YYYY-MM-DD` or `M/D/YYYY` (either part one or two digits) to ISO `YYYY-MM-DD`; null if not a real date. */
export function parseDate(s: string): string | null {
  const t = s.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  let year: number, month: number, day: number;
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (us) [month, day, year] = [Number(us[1]), Number(us[2]), Number(us[3])];
  else return null;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Amount text to integer cents, never through a float: `12`, `-12.34`, `0.1`, `$1,234.56`, `-$5.00`,
 * `$-5.00`. Null for anything else, including three or more decimals.
 */
export function parseAmountToCents(s: string): number | null {
  const m = /^([+-]?)\$?([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(s.trim());
  if (!m) return null;
  const [, signBefore = "", signAfter = "", whole = "", fraction = ""] = m;
  if (signBefore && signAfter) return null;
  const negative = (signBefore || signAfter) === "-";
  const cents = Number(whole.replaceAll(",", "")) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return negative && cents !== 0 ? -cents : cents;
}

/** Identity of a transaction: the same bank row always gives the same key, so re-imports add nothing. */
export function identityKey(date: string, amountCents: number, description: string, occurrence: number): string {
  const normalized = description.trim().toUpperCase().replace(/\s+/g, " ");
  return `${date}|${amountCents}|${normalized}|${occurrence}`;
}

export type ParsedTxn = { date: string; description: string; amountCents: number; identity: string };
export type ParseResult = { ok: true; rows: ParsedTxn[] } | { ok: false; line: number; error: string };

const REQUIRED = ["date", "description", "amount"] as const;

/** A bank CSV with Date, Description and Amount headers (any order, extra columns ignored). Stops at the first bad row. */
export function parseBankCsv(text: string): ParseResult {
  let rows: CsvRow[];
  try {
    rows = parseCsv(text);
  } catch (e) {
    if (e instanceof CsvError) return { ok: false, line: e.line, error: e.message };
    throw e;
  }
  const [headerRow, ...dataRows] = rows;
  if (!headerRow) return { ok: false, line: 1, error: "line 1: the file is empty" };
  const header = headerRow.cells.map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((name) => !header.includes(name));
  if (missing.length > 0) {
    return { ok: false, line: headerRow.line, error: `line ${headerRow.line}: missing header ${missing.join(", ")}` };
  }
  const di = header.indexOf("date");
  const si = header.indexOf("description");
  const ai = header.indexOf("amount");
  const seen = new Map<string, number>();
  const out: ParsedTxn[] = [];
  for (const { line, cells } of dataRows) {
    const fail = (error: string) => ({ ok: false as const, line, error: `line ${line}: ${error}` });
    const rawDate = cells[di] ?? "";
    const rawAmount = cells[ai] ?? "";
    const description = (cells[si] ?? "").trim();
    const date = parseDate(rawDate);
    if (date === null) return fail(`date '${rawDate}' is not YYYY-MM-DD or MM/DD/YYYY`);
    const amountCents = parseAmountToCents(rawAmount);
    if (amountCents === null) return fail(`amount '${rawAmount}' is not a number`);
    if (description === "") return fail("description is empty");
    const base = identityKey(date, amountCents, description, 0);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    out.push({ date, description, amountCents, identity: identityKey(date, amountCents, description, occurrence) });
  }
  return { ok: true, rows: out };
}
