import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { listTransactions, openDb, recordEvent } from "./db";

let dir: string;
let dbFile: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  dbFile = join(dir, "ledger.db");
  db = openDb(dbFile);
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("health answers ok", async () => {
  const res = await createApp(db).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

test("events are counted by type, with zeros for types not seen", async () => {
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 0 });
  recordEvent(db, "opened");
  recordEvent(db, "opened");
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 2 });
});

test("stats prints the same format with no database at all", () => {
  const empty = mkdtempSync(join(tmpdir(), "stats-test-"));
  try {
    const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: empty }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("opened 0");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

function postFile(name: string, text = readFileSync(join("fixtures", name), "utf8")) {
  const body = new FormData();
  body.append("file", new File([text], name, { type: "text/csv" }));
  return createApp(db).request("/api/imports", { method: "POST", body });
}

async function getTransactions() {
  return (await (await createApp(db).request("/api/transactions")).json()) as { date: string; description: string; amountCents: number }[];
}

const ISO_ROWS = [
  { date: "2025-03-04", description: "Gum", amountCents: -10 },
  { date: "2025-03-04", description: "Refund", amountCents: 20 },
  { date: "2025-03-03", description: "Bus Fare", amountCents: -275 },
  { date: "2025-03-03", description: "Bus Fare", amountCents: -275 },
  { date: "2025-03-02", description: "Paycheck, ACME Corp", amountCents: 250000 },
  { date: "2025-03-01", description: "Corner Coffee", amountCents: -450 },
];

test("importing a CSV stores every transaction once, in integer cents", async () => {
  const res = await postFile("iso.csv");
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ fileName: "iso.csv", total: 6, added: 6, alreadyPresent: 0 });
  expect(await getTransactions()).toMatchObject(ISO_ROWS);
});

test("re-importing the same file adds nothing and says how many were already there", async () => {
  await postFile("iso.csv");
  const res = await postFile("iso.csv");
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ total: 6, added: 0, alreadyPresent: 6 });
  expect(await getTransactions()).toHaveLength(6);
  const imports = db.query("SELECT added, already_present AS alreadyPresent FROM imports ORDER BY id").all();
  expect(imports).toEqual([{ added: 6, alreadyPresent: 0 }, { added: 0, alreadyPresent: 6 }]);
});

test("an overlapping file adds only the rows not already stored", async () => {
  await postFile("iso.csv");
  const extra = "Date,Description,Amount\n2025-03-03,Bus Fare,-2.75\n2025-03-03,Bus Fare,-2.75\n2025-03-03,Bus Fare,-2.75\n";
  expect(await (await postFile("overlap.csv", extra)).json()).toMatchObject({ added: 1, alreadyPresent: 2 });
  expect(await getTransactions()).toHaveLength(7);
});

test("MM/DD/YYYY dates are stored as ISO dates", async () => {
  expect((await postFile("us.csv")).status).toBe(200);
  expect(await getTransactions()).toMatchObject([
    { date: "2025-03-05", description: "Bookshop", amountCents: -1899 },
    { date: "2025-03-02", description: "Paycheck, ACME Corp", amountCents: 250000 },
    { date: "2025-03-01", description: "Corner Coffee", amountCents: -450 },
  ]);
});

test("a malformed row is reported by line and nothing from the file is saved", async () => {
  const res = await postFile("malformed.csv");
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "line 3: amount 'abc' is not a number", line: 3 });
  expect(await getTransactions()).toEqual([]);
  expect(db.query("SELECT COUNT(*) AS n FROM imports").get()).toEqual({ n: 0 });
});

test("an upload with no file is refused", async () => {
  const res = await createApp(db).request("/api/imports", { method: "POST", body: new FormData() });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "Choose a CSV file to import." });
});

test("transactions survive a restart", async () => {
  await postFile("iso.csv");
  db.close();
  db = openDb(dbFile);
  expect(listTransactions(db)).toHaveLength(6);
  expect(await getTransactions()).toMatchObject(ISO_ROWS);
});
