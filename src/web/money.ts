/** Integer cents for display: `-$1,234.56`, `$0.10`. The UI's only place that formats money. */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const rest = abs % 100;
  const dollars = ((abs - rest) / 100).toLocaleString("en-US");
  return `${cents < 0 ? "-" : ""}$${dollars}.${String(rest).padStart(2, "0")}`;
}
