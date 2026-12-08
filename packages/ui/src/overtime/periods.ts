const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A period's short name on an axis: "12 Jan" for a week, "Jan 2025" for a month. */
export function periodLabel(step: string, start: number): string {
  const d = new Date(start * 1000);
  const month = MONTHS[d.getUTCMonth()] ?? "";
  return step === "week" ? `${d.getUTCDate()} ${month}` : `${month} ${d.getUTCFullYear()}`;
}

/** A period's full name: "Week of 12 Jan 2025" or "Jan 2025". */
export function periodTitle(step: string, start: number): string {
  const d = new Date(start * 1000);
  const month = MONTHS[d.getUTCMonth()] ?? "";
  return step === "week" ? `Week of ${d.getUTCDate()} ${month} ${d.getUTCFullYear()}` : `${month} ${d.getUTCFullYear()}`;
}
