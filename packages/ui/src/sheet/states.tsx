import type { ComponentType, ReactNode } from "react";
import { Check, CircleAlert, Inbox, Lock, TriangleAlert, type LucideProps } from "lucide-react";
import { Button } from "./controls";
import { cx } from "./atoms";

export type StateKind = "empty" | "clear" | "error";

/** The one pattern for a section with nothing to show: Empty (what is missing), Clear (a queue that is good to see empty) or Error (what failed, and Try again). The section keeps its head. */
export function SectionState({
  kind = "empty",
  icon,
  title,
  text,
  action,
  minHeight = 160,
  fill = false,
}: {
  kind?: StateKind;
  icon?: ComponentType<LucideProps>;
  title: ReactNode;
  text?: ReactNode;
  action?: { label: string; onClick?: () => void; href?: string };
  minHeight?: number;
  fill?: boolean;
}) {
  const Icon = icon ?? (kind === "clear" ? Check : kind === "error" ? CircleAlert : Inbox);
  const tile =
    kind === "clear"
      ? "bg-presence-active-bg text-presence-active-ink"
      : kind === "error"
        ? "bg-presence-gone-bg text-presence-gone-ink"
        : "bg-sunken text-ink-2";
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cx(
        "flex w-full flex-col items-center justify-center gap-3 py-6",
        fill && "flex-1 self-stretch",
      )}
      style={{ minHeight }}
    >
      <span className={cx("grid size-10 place-items-center rounded-[10px]", tile)}>
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex flex-col items-center gap-0.5 text-center">
        <span className="t-body-m text-ink">{title}</span>
        {text && <span className="max-w-[280px] t-small text-ink-3 text-pretty">{text}</span>}
      </span>
      {(action || kind === "error") && (
        <Button
          size="sm"
          variant="secondary"
          onClick={action?.onClick ?? (() => window.location.reload())}
          href={action?.href}
        >
          {action?.label ?? "Try again"}
        </Button>
      )}
    </div>
  );
}

/** A section that cannot be read just now, at the section's own height. Sign-in: one quiet "Needs sign-in" line, while the page's banner holds the one Sign in again. Error: what failed, with Try again. */
export function LineState({
  kind = "sign-in",
  text,
  onRetry,
  minHeight = 160,
}: {
  kind?: "sign-in" | "error";
  text?: ReactNode;
  onRetry?: () => void;
  minHeight?: number;
}) {
  if (kind === "sign-in")
    return (
      <div
        role="status"
        className="flex w-full flex-1 items-center justify-center gap-2 rounded-lg bg-sunken t-body text-ink-3"
        style={{ minHeight }}
      >
        <Lock size={14} aria-hidden />
        {text ?? "Needs sign-in"}
      </div>
    );
  return (
    <div
      role="alert"
      className="flex w-full items-center gap-2 rounded-lg bg-presence-gone-bg px-3 py-2.5 t-body text-ink-2"
    >
      <TriangleAlert size={14} aria-hidden className="shrink-0 text-presence-gone-ink" />
      <span className="min-w-0 flex-1">{text}</span>
      <button
        type="button"
        onClick={onRetry ?? (() => window.location.reload())}
        className="plain-button focus-ring t-body-m text-ink underline-offset-2 hover:underline"
      >
        Try again
      </button>
    </div>
  );
}

/** A grey block in the shape of what is loading. */
export function Skel({
  w,
  h = 12,
  className,
  round = false,
}: {
  w?: number | string;
  h?: number;
  className?: string;
  round?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cx(
        "block animate-pulse bg-(--color-bg-skeleton)",
        round ? "rounded-full" : "rounded-[4px]",
        className,
      )}
      style={{ width: w ?? "100%", height: h }}
    />
  );
}

/** Loading rows of a table: a photo, a name and a number on each. */
export function SkelRows({ n = 6, avatar = true }: { n?: number; avatar?: boolean }) {
  return (
    <div aria-hidden className="flex w-full flex-col">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-3 border-rule px-2 [&+&]:border-t">
          {avatar && <Skel w={20} h={20} round />}
          <Skel w={`${30 + ((i * 17) % 30)}%`} />
          <span className="flex-1" />
          <Skel w={48} />
        </div>
      ))}
    </div>
  );
}

/** A loading chart: bars on the baseline, no counts, no controls. */
export function SkelBars({ n = 24, h = 200 }: { n?: number; h?: number }) {
  return (
    <div
      aria-hidden
      className="flex w-full items-end gap-1 border-b border-(--chart-axis)"
      style={{ height: h }}
    >
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className="block flex-1 animate-pulse rounded-t-[2px] bg-(--color-bg-skeleton)"
          style={{ height: `${25 + ((i * 37) % 60)}%` }}
        />
      ))}
    </div>
  );
}

/** A loading Ledger: the label, the figure and its rows. */
export function SkelLedger({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-hidden className="flex w-full shrink-0 flex-col gap-3 lg:w-ledger">
      <Skel w={96} h={14} />
      <Skel w={140} h={40} />
      <Skel w={120} h={12} />
      <div className="mt-3 flex flex-col">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-[38px] items-center justify-between border-t border-rule">
            <Skel w={90} />
            <Skel w={44} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A loading screen in the sheet's shape: the hero, then a section of rows. */
export function SkelScreen() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger />
        <div className="flex-1">
          <SkelBars />
        </div>
      </div>
      <div className="h-px bg-rule" />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows />
      </div>
    </div>
  );
}
