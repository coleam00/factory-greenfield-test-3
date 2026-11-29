import { expect, test } from "bun:test";
import { formatCents } from "./money";

test("cents format with a sign, thousands separators and two decimals", () => {
  expect(formatCents(0)).toBe("$0.00");
  expect(formatCents(10)).toBe("$0.10");
  expect(formatCents(10 + 20)).toBe("$0.30");
  expect(formatCents(-450)).toBe("-$4.50");
  expect(formatCents(-123456)).toBe("-$1,234.56");
  expect(formatCents(250000)).toBe("$2,500.00");
});
