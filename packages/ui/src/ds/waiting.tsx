import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { SkeletonRow } from "./SkeletonRow";
import { Spinner } from "./Spinner";

export const WAIT_AFTER = 300;
export const WAIT_LEAST = 300;

/** Whether to show a sign that something is being read: it comes only after `after` ms of waiting and then stays for at least `least` ms, so a quick answer shows nothing and a sign never blinks. */
export function useWaitSign(waiting: boolean, after = WAIT_AFTER, least = WAIT_LEAST): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (waiting) {
      if (shown) return;
      const timer = setTimeout(() => {
        since.current = Date.now();
        setShown(true);
      }, after);
      return () => clearTimeout(timer);
    }
    if (!shown) return;
    const timer = setTimeout(
      () => setShown(false),
      Math.max(0, least - (Date.now() - since.current)),
    );
    return () => clearTimeout(timer);
  }, [waiting, shown, after, least]);
  return shown;
}

/** What the Site's line at the top listens to: a page reading something of its own, while it still shows the answer before, tells it here. */
export const ReadingContext = createContext<(on: boolean) => void>(() => {});

/** Says to the line at the top that this page is reading, for as long as `on` is true. */
export function useReading(on: boolean): void {
  const set = useContext(ReadingContext);
  useEffect(() => {
    if (!on) return;
    set(true);
    return () => set(false);
  }, [on, set]);
}

/** A skeleton's wrapper: the line at the top runs for as long as it is on show. */
export function Reading({ children }: { children: ReactNode }) {
  useReading(true);
  return children;
}

/** A small spinner beside the control that asked for something; its place is kept, so nothing moves when it comes. */
export function WaitMark({
  waiting,
  label = "Reading",
  size = 16,
  className,
}: {
  waiting: boolean;
  label?: string;
  size?: number;
  className?: string;
}) {
  const shown = useWaitSign(waiting);
  return (
    <span
      role="status"
      aria-live="polite"
      className={cx("inline-grid shrink-0 place-items-center text-tertiary", className)}
      style={{ width: size, height: size }}
    >
      {shown && (
        <>
          <Spinner size={size} />
          <span className="sr-only">{label}</span>
        </>
      )}
    </span>
  );
}

/** Keeps the old answer on show, quieter and with a small spinner in its corner, while the new one for the same place is read. It never unmounts its children. */
export function Refreshing({
  busy,
  children,
  label = "Reading",
  className,
  mark = true,
  markPlace = "top-3 right-4",
}: {
  busy: boolean;
  children: ReactNode;
  label?: string;
  className?: string;
  mark?: boolean;
  markPlace?: string;
}) {
  const shown = useWaitSign(busy);
  return (
    <div data-stale={shown} aria-busy={shown} className={cx("relative", className)}>
      {children}
      {shown && mark && (
        <span
          data-wait-mark
          role="status"
          className={cx("pointer-events-none absolute z-10 text-secondary", markPlace)}
        >
          <Spinner size={16} />
          <span className="sr-only">{label}</span>
        </span>
      )}
    </div>
  );
}

const count = (n: number) => n.toLocaleString("en-US");

/** A pane that waits: its final height from the first frame, skeleton rows and a spinner that come after 300 ms, and, after 2 s, words that say what is being read, with a count when one is known. */
export function WaitingPane({
  height,
  rows = 4,
  shape = "two",
  rowClassName,
  chart = false,
  words = "Reading from GitHub",
  done,
  total,
  className,
}: {
  /** The height the answer will have, in px or any CSS length. */
  height: number | string;
  rows?: number;
  shape?: "one" | "two";
  rowClassName?: string;
  chart?: boolean;
  words?: string;
  done?: number | null;
  total?: number | null;
  className?: string;
}) {
  const said =
    done == null
      ? words
      : total != null && total > 0
        ? `${words}: ${count(done)} of ${count(total)}`
        : `${words}: ${count(done)} so far`;
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={said}
      className={cx("relative flex flex-col overflow-clip", className)}
      style={{ height, minHeight: height }}
    >
      <div aria-hidden className="wait-sign flex min-h-0 flex-1 flex-col overflow-clip">
        {chart && <SkeletonRow shape="chart" />}
        {Array.from({ length: rows }, (_, i) => (
          <SkeletonRow key={i} shape={shape} className={rowClassName} />
        ))}
      </div>
      <div
        aria-hidden
        className="wait-sign pointer-events-none absolute top-2 right-2 flex items-center gap-2 rounded-md bg-surface-sheet px-2 py-1 text-secondary"
      >
        <span className="wait-sign-late type-small-13">{said}</span>
        <Spinner size={16} />
      </div>
    </div>
  );
}
