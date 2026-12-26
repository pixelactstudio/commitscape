import { useRouterState } from "@tanstack/react-router";

export type YouSpan = "30d" | "90d" | "1y" | "all";

export const YOU_SPANS: readonly { value: YouSpan; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "1y", label: "12 months" },
  { value: "all", label: "All of it" },
];

const DAYS: Record<Exclude<YouSpan, "all">, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The span a personal screen's address names, or 12 months. */
export function youSpanOf(value: unknown, fallback: YouSpan = "1y"): YouSpan {
  return YOU_SPANS.some((s) => s.value === value) ? (value as YouSpan) : fallback;
}

/** The days a span covers, ending today; null for all time. */
export function spanDays(span: YouSpan): number | null {
  return span === "all" ? null : DAYS[span];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day written as "10 Dec 2026". */
export function dayLabel(d: Date): string {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The dates a span covers, written out; all time starts at `first` when it is known. */
export function spanRange(span: YouSpan, now = new Date(), first?: Date | null): string | null {
  const days = spanDays(span);
  const from = days === null ? first : new Date(now.getTime() - (days - 1) * 86_400_000);
  return from ? `${dayLabel(from)} – ${dayLabel(now)}` : null;
}

/** The address's `w`, kept by every personal screen that reads a Window. */
export function youSearch(search: Record<string, unknown>): { w?: YouSpan } {
  return YOU_SPANS.some((s) => s.value === search.w) ? { w: search.w as YouSpan } : {};
}

/** The span on view on a personal screen. */
export function useYouSpan(fallback: YouSpan = "1y"): YouSpan {
  const raw = useRouterState({ select: (s) => (s.location.search as Record<string, unknown>).w });
  return youSpanOf(raw, fallback);
}
