import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { date, withinDayAgo } from "../format";

/** The time the server drew the page at, in Unix seconds, which the Site hands to the page: the browser draws the same words with it until it has taken over. */
export const ServerClockContext = createContext<number | null>(null);

/** The moment a page is drawn as of, in Unix seconds, when it is not now: a Copy says "today" of the day it was made. */
export const DrawnAsOfContext = createContext<number | null>(null);

/** Minutes east of UTC of the clock a Report tells its dates on. */
export const ReportOffsetContext = createContext<number>(0);

const noChange = () => () => {};

/** The time for words like "3 hours ago", in Unix seconds: the server's own while the page is drawn on the server and hydrated, so both draw the same, then the browser's, read again every 30 seconds. A page drawn as of another moment keeps that one. */
export function useNow(): number {
  const asOf = useContext(DrawnAsOfContext);
  const served = useContext(ServerClockContext);
  const hydrated = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(timer);
  }, []);
  return asOf ?? (hydrated || served === null ? now : served);
}

/** The clock every date of a Report is told on: `now`, which words like "3 hours ago" count back from, never the moment the Report was read, and the `offset` in minutes east of UTC that turns a moment into its day and its hour. */
export function useReportClock(): { now: number; offset: number } {
  return { now: useNow(), offset: useContext(ReportOffsetContext) };
}

/** How long before `now` a Report was read: minutes and hours within a day, then days, then the date. */
export function readAgo(now: number, at: number): string {
  const seconds = Math.max(0, now - at);
  if (seconds < 86_400) return withinDayAgo(seconds);
  if (seconds < 30 * 86_400) {
    const days = Math.round(seconds / 86_400);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }
  return `on ${date(at)}`;
}
