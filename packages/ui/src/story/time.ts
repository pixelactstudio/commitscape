const DAY = 86_400;

export const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** The unix second a calendar month starts, in UTC. */
export function monthStart(seconds: number): number {
  const d = new Date(seconds * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
}

/** The month after the one starting at `start`. */
export function nextMonth(start: number): number {
  const d = new Date(start * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
}

/** A month in words: "Jun 2023". */
export function monthWords(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A day in short words: "12 Oct". */
export function shortDay(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`;
}

/** Commits a day, from `firstDay` (days since 1970), summed into calendar months. */
export function daysToMonths(
  firstDay: number,
  days: readonly number[],
): { start: number; value: number }[] {
  const out: { start: number; value: number }[] = [];
  days.forEach((n, i) => {
    const start = monthStart((firstDay + i) * DAY);
    const last = out.at(-1);
    if (last && last.start === start) last.value += n;
    else out.push({ start, value: n });
  });
  return out;
}

/** How long ago a moment was, against the Report's anchor: "today", "yesterday", "3d ago", or the date. */
export function ago(seconds: number | null | undefined, anchor: number): string {
  if (seconds === null || seconds === undefined) return "";
  const days = Math.floor(anchor / DAY) - Math.floor(seconds / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days}d ago`;
  const d = new Date(seconds * 1000);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A span of time in years and months: "7 years and 9 months", "5 months", "12 days". */
export function span(fromSeconds: number, toSeconds: number): string {
  const days = Math.max(0, (toSeconds - fromSeconds) / DAY);
  if (days < 45) return `${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"}`;
  const months = Math.round(days / 30.44);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years > 0 ? `${years} ${years === 1 ? "year" : "years"}` : "";
  const m = rest > 0 ? `${rest} ${rest === 1 ? "month" : "months"}` : "";
  return [y, m].filter(Boolean).join(" and ");
}

/** A tenure, short: "1y 4m", "7m", "12d". */
export function shortSpan(days: number): string {
  if (days < 30) return `${Math.max(0, Math.round(days))}d`;
  const months = Math.round(days / 30.44);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest}m`;
  return rest === 0 ? `${years}y` : `${years}y ${rest}m`;
}

/** Names joined as people say them: "Jordan, Maya and Priya". */
export function joined(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A UTC offset in minutes as "UTC+5:30". */
export function offsetWords(minutes: number): string {
  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "−";
  const m = Math.abs(minutes);
  return `UTC${sign}${Math.floor(m / 60)}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""}`;
}

/** The median of some numbers. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** A change in share, in percentage points: "+6 pts", "−1 pt". */
export function points(now: number, before: number): number {
  return Math.round((now - before) * 100);
}

/** The share of a week's commits in some days and hours. */
export function weekShare(
  week: readonly (readonly number[])[],
  days: readonly number[],
  from: number,
  to: number,
): { n: number; total: number } {
  let n = 0;
  let total = 0;
  week.forEach((hours, d) =>
    hours.forEach((c, h) => {
      total += c;
      const inHours = from <= to ? h >= from && h < to : h >= from || h < to;
      if (days.includes(d) && inHours) n += c;
    }),
  );
  return { n, total };
}

/** The longest run of days with a commit: where it starts (days since 1970) and how long it is. */
export function longestRun(
  firstDay: number,
  days: readonly number[],
): { from: number; days: number } | null {
  let best: { from: number; days: number } | null = null;
  let start = -1;
  days.forEach((n, i) => {
    if (n > 0) {
      if (start < 0) start = i;
      const len = i - start + 1;
      if (!best || len > best.days) best = { from: firstDay + start, days: len };
    } else start = -1;
  });
  return best;
}
