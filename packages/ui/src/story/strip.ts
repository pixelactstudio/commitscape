import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { OVERVIEW_TOP, type DataSource, type Overview, type Params } from "@commitscape/data";
import { dataQuery } from "../data";
import { daysToMonths, nextMonth } from "./time";

const DAY = 86_400;

const SPAN_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The repository's whole history as commits a month, each marked in or out of the Window asked for, for the strip in the Window control; asked in the browser after the page is drawn, from the all-time Overview the Report keeps. */
export function useHistoryStrip(
  source: DataSource,
  params: Params,
  anchor: number,
): { bars: { value: number; inWindow: boolean }[]; from: string } | null {
  const q = useQuery({
    ...dataQuery<Overview & { months?: { start: number; commits: number }[] }>(
      source,
      "/api/overview",
      { window: "all", top: OVERVIEW_TOP },
    ),
  });
  const hydrated = useSyncExternalStore(noop, yes, no);
  const o = q.data?.data;
  if (!o || !hydrated) return null;
  const months =
    o.months && o.months.length > 0
      ? o.months.map((m) => ({ start: m.start, value: m.commits }))
      : daysToMonths(o.first_day, o.days);
  if (months.length === 0) return null;
  const from =
    typeof params.from === "number"
      ? params.from
      : typeof params.window === "string" && SPAN_DAYS[params.window]
        ? anchor - (SPAN_DAYS[params.window] ?? 0) * DAY
        : null;
  const to = typeof params.to === "number" ? params.to : anchor;
  return {
    bars: months.map((m) => ({
      value: m.value,
      inWindow: from === null ? true : nextMonth(m.start) > from && m.start <= to,
    })),
    from: String(new Date((months[0]?.start ?? 0) * 1000).getUTCFullYear()),
  };
}

const noop = () => () => {};
const yes = () => true;
const no = () => false;
