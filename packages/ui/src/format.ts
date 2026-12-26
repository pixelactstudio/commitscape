export function grouped(n: number): string {
  const whole = Math.round(n);
  if (whole >= 0 && whole < 1000 && !Object.is(whole, -0)) return String(whole);
  return whole.toLocaleString("en-US");
}

export function compact(n: number): string {
  const units: [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ];
  for (const [size, unit] of units) {
    if (n >= size) {
      const v = n / size;
      return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}${unit}`;
    }
  }
  return grouped(n);
}

/** A moment less than a day back, in words: "12 minutes ago", "3 hours ago". */
export function withinDayAgo(seconds: number): string {
  const [n, unit] =
    seconds < 3600
      ? [Math.max(1, Math.round(seconds / 60)), "minute"]
      : [Math.round(seconds / 3600), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

export function share(part: number, whole: number): string {
  if (whole === 0) return "—";
  const p = Math.round((part * 100) / whole);
  return p === 0 && part > 0 ? "<1%" : `${p}%`;
}

const MONTHS = [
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

/** A day as "4 Aug 2026": the same words in every browser and on the server, whatever the locale's own short month. */
export function day(days: number): string {
  const d = new Date(days * 86_400_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** A month as "March 2019", from a day number. */
export function month(days: number): string {
  const d = new Date(days * 86_400_000);
  return `${FULL_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The number of the day a moment falls on, on a clock `offset` minutes east of UTC. */
export function dayAt(seconds: number, offset = 0): number {
  return Math.floor((seconds + offset * 60) / 86_400);
}

/** The day of a moment as "4 Aug 2026", on a clock `offset` minutes east of UTC. */
export function date(seconds: number, offset = 0): string {
  return day(dayAt(seconds, offset));
}

export function duration(days: number): string {
  if (days < 45)
    return `${Math.max(0, Math.round(days))} ${Math.round(days) === 1 ? "day" : "days"}`;
  if (days < 365) return `${Math.round(days / 30)} months`;
  const years = Math.round((days / 365.25) * 10) / 10;
  return `${years} ${years === 1 ? "year" : "years"}`;
}

export function many(n: number, one: string, more: string): string {
  return `${grouped(n)} ${n === 1 ? one : more}`;
}

export const WINDOW_WORDS: Record<string, string> = {
  "30d": "the last 30 days",
  "90d": "the last 90 days",
  "1y": "the last year",
  all: "all time",
  range: "the dates chosen",
};

/** A Window in words that follow a count: "in the last 30 days", "over all time". */
export function within(window: string): string {
  if (window === "all") return "over all time";
  if (window === "range") return "over the dates chosen";
  return `in ${WINDOW_WORDS[window] ?? window}`;
}

/** A number where room is short: in full below 10,000, then in k and M. */
export function short(n: number): string {
  return Math.abs(n) >= 10_000 ? compact(n) : grouped(n);
}

/** A count of lines in a row: in full below 10,000, then in k with one decimal. */
export function tight(n: number): string {
  if (n < 10_000) return grouped(n);
  if (n >= 1e6) return compact(n);
  return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
}
