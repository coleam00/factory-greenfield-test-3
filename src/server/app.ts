import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { parseBankCsv } from "./csv";
import { countEvents, importTransactions, listTransactions } from "./db";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
export function createApp(db: Database): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));

  // One uploaded bank CSV (multipart field `file`). A malformed file saves nothing and names the bad line;
  // a file that is not UTF-8 is refused rather than stored garbled.
  app.post("/api/imports", async (c) => {
    const file = (await c.req.parseBody()).file;
    if (!(file instanceof File)) return c.json({ error: "Choose a CSV file to import." }, 400);
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      return c.json({ error: `${file.name} is not UTF-8 text. Save it as a UTF-8 CSV and import it again.` }, 400);
    }
    const parsed = parseBankCsv(text);
    if (!parsed.ok) return c.json({ error: parsed.error, line: parsed.line }, 400);
    const result = importTransactions(db, file.name, parsed.rows);
    return c.json({ ...result, fileName: file.name, total: parsed.rows.length });
  });

  app.get("/api/transactions", (c) => c.json(listTransactions(db)));

  // Nothing fails silently: an unexpected error reaches the UI as a message.
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: `Something went wrong: ${err.message}` }, 500);
  });
  return app;
}
