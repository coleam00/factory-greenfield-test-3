import { expect, test } from "bun:test";
import { parseAmountToCents, parseBankCsv, parseCsv, parseDate } from "./csv";

test("dates in YYYY-MM-DD and MM/DD/YYYY become ISO", () => {
  expect(parseDate("2025-03-01")).toBe("2025-03-01");
  expect(parseDate("03/01/2025")).toBe("2025-03-01");
  expect(parseDate("3/5/2025")).toBe("2025-03-05");
  expect(parseDate(" 2024-02-29 ")).toBe("2024-02-29");
  expect(parseDate("02/29/2000")).toBe("2000-02-29");
});

test("impossible or unknown dates are rejected", () => {
  for (const s of ["2025-02-29", "2025-02-30", "1900-02-29", "13/01/2025", "2025-00-10", "04/31/2025", "2025/03/01", "01-03-2025", ""]) {
    expect(parseDate(s)).toBeNull();
  }
});

test("amounts become integer cents without floats", () => {
  expect(parseAmountToCents("12")).toBe(1200);
  expect(parseAmountToCents("-12.34")).toBe(-1234);
  expect(parseAmountToCents("0.1")).toBe(10);
  expect(parseAmountToCents("0.29")).toBe(29);
  expect(parseAmountToCents("$1,234.56")).toBe(123456);
  expect(parseAmountToCents("-$5.00")).toBe(-500);
  expect(parseAmountToCents("$-5.00")).toBe(-500);
  expect(parseAmountToCents("+7.5")).toBe(750);
  expect(parseAmountToCents("-0.00")).toBe(0);
});

test("amounts that are not money are rejected", () => {
  for (const s of ["", "abc", "1.234", "1,23.00", "--5", "-$-5", "1.", ".5", "1e3", "99999999999999999"]) {
    expect(parseAmountToCents(s)).toBeNull();
  }
});

test("CSV cells: quotes, commas, doubled quotes, CRLF, a BOM, and blank lines keep line numbers", () => {
  const rows = parseCsv('\uFEFFa,b\r\n\r\n"x, ""y""",z\r\n"multi\nline",w\n');
  expect(rows).toEqual([
    { line: 1, cells: ["a", "b"] },
    { line: 3, cells: ['x, "y"', "z"] },
    { line: 4, cells: ["multi\nline", "w"] },
  ]);
});

test("an unclosed quote is reported by line", () => {
  expect(parseBankCsv('Date,Description,Amount\n2025-03-01,"Coffee,-4.50\n')).toEqual({
    ok: false,
    line: 2,
    error: "line 2: a quoted field is never closed",
  });
});

test("headers are found in any order and case, extra columns ignored", () => {
  const r = parseBankCsv(" amount ,Memo,DESCRIPTION,date\n-4.50,x,Corner Coffee,2025-03-01\n");
  expect(r).toEqual({
    ok: true,
    rows: [{ date: "2025-03-01", description: "Corner Coffee", amountCents: -450, identity: "2025-03-01|-450|CORNER COFFEE|1" }],
  });
});

test("a missing header fails at line 1 naming it", () => {
  expect(parseBankCsv("Date,Amount\n2025-03-01,1\n")).toEqual({ ok: false, line: 1, error: "line 1: missing header description" });
});

test("a malformed row reports its line number", () => {
  const r = parseBankCsv("Date,Description,Amount\n2025-03-01,Coffee,-4.50\n\n2025-03-02,Mystery,abc\n");
  expect(r).toEqual({ ok: false, line: 4, error: "line 4: amount 'abc' is not a number" });
  expect(parseBankCsv("Date,Description,Amount\n2025-02-30,Coffee,1\n")).toMatchObject({ ok: false, line: 2 });
  expect(parseBankCsv("Date,Description,Amount\n2025-03-01, ,1\n")).toMatchObject({ ok: false, line: 2 });
});

test("identical rows get occurrence numbers, so both are kept with distinct identities", () => {
  const r = parseBankCsv("Date,Description,Amount\n2025-03-03,Bus Fare,-2.75\n2025-03-03,bus  fare ,-2.75\n2025-03-04,Bus Fare,-2.75\n");
  if (!r.ok) throw new Error(r.error);
  expect(r.rows.map((t) => t.identity)).toEqual([
    "2025-03-03|-275|BUS FARE|1",
    "2025-03-03|-275|BUS FARE|2",
    "2025-03-04|-275|BUS FARE|1",
  ]);
});

test("a header with no rows is an empty import; an empty file is an error", () => {
  expect(parseBankCsv("Date,Description,Amount\n")).toEqual({ ok: true, rows: [] });
  expect(parseBankCsv("")).toMatchObject({ ok: false, line: 1 });
});
