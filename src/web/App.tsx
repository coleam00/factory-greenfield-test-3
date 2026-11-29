import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { formatCents } from "./money";

type Transaction = { id: number; date: string; description: string; amountCents: number };
type ImportResponse = { fileName: string; total: number; added: number; alreadyPresent: number };
type Message = { text: string; error: boolean };

function importMessage({ fileName, total, added, alreadyPresent }: ImportResponse): string {
  if (total === 0) return `${fileName} has no transactions.`;
  if (added === 0) return `No new transactions: all ${total} in ${fileName} were already imported.`;
  const already = alreadyPresent > 0 ? `, ${alreadyPresent} were already imported` : "";
  return `Imported ${added} new transactions from ${fileName}${already}.`;
}

async function fetchTransactions(): Promise<Transaction[]> {
  const res = await fetch("/api/transactions");
  if (!res.ok) throw new Error(`Could not load transactions (HTTP ${res.status}).`);
  return res.json();
}

// The first screen: import a bank CSV and see every transaction.
export function App() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [message, setMessage] = useState<Message | null>(null);

  const latestLoad = useRef(0);

  const showError = (e: unknown) => setMessage({ text: e instanceof Error ? e.message : String(e), error: true });

  // Only the newest list request sets the table, so an older one resolving late can't overwrite it.
  async function loadTransactions() {
    const ticket = ++latestLoad.current;
    const rows = await fetchTransactions();
    if (ticket === latestLoad.current) setTransactions(rows);
  }

  useEffect(() => {
    loadTransactions().catch(showError);
  }, []);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = ""; // so picking the same file again re-imports it
    if (!file) return;
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/imports", { method: "POST", body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Import failed (HTTP ${res.status}).`);
      setMessage({ text: importMessage(data), error: false });
      await loadTransactions();
    } catch (err) {
      showError(err);
    }
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 960, margin: "2rem auto", padding: "0 1rem" }}>
      <h1>Ledger Lens</h1>
      <label>
        Import a bank CSV: <input type="file" accept=".csv,text/csv" onChange={onFile} />
      </label>
      <p aria-live="polite" style={{ color: message?.error ? "#b00020" : undefined, minHeight: "1.5em" }}>
        {message?.text}
      </p>
      {transactions.length === 0 ? (
        <p>No transactions yet. Import a CSV to start.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", padding: "0.25rem 0.5rem" }}>Date</th>
                <th style={{ textAlign: "left", padding: "0.25rem 0.5rem" }}>Description</th>
                <th style={{ textAlign: "right", padding: "0.25rem 0.5rem" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id} style={{ borderTop: "1px solid #ddd" }}>
                  <td style={{ padding: "0.25rem 0.5rem", whiteSpace: "nowrap" }}>{t.date}</td>
                  <td style={{ padding: "0.25rem 0.5rem" }}>{t.description}</td>
                  <td style={{ padding: "0.25rem 0.5rem", textAlign: "right", whiteSpace: "nowrap" }}>
                    {formatCents(t.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
