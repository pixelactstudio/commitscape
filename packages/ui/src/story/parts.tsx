import { Fragment, type ComponentType, type ReactNode } from "react";
import type { LucideProps } from "lucide-react";
import { cx } from "../sheet/atoms";
import { Donut } from "../charts/Donut";
import { Skel } from "../sheet/states";
import { fill, type Mark } from "../sheet/tones";
import { compact, grouped } from "../format";

export type ShareItem = {
  key: string;
  label: ReactNode;
  value: number;
  tone?: Mark;
  colour?: string;
};

/** A composition as a donut beside its legend, a row each with its number and share; what the rows leave of `total` is one more part, Other. */
export function ShareList({
  items,
  total,
  short = false,
  label,
  figure,
  unit,
}: {
  items: readonly ShareItem[];
  total?: number;
  short?: boolean;
  label: string;
  figure?: ReactNode;
  unit?: ReactNode;
}) {
  const sum = items.reduce((s, i) => s + i.value, 0);
  const whole = total ?? sum;
  const parts = items.map((i) => ({
    label: i.label,
    value: i.value,
    colour: i.colour ?? (i.tone ? fill(i.tone) : "var(--color-text-disabled)"),
  }));
  if (whole > sum) parts.push({ label: "Other", value: whole - sum, colour: fill("mist") });
  return (
    <Donut
      label={label}
      parts={parts}
      size={128}
      thick={18}
      figure={figure ?? (short ? compact(whole) : grouped(whole))}
      unit={unit}
      format={short ? compact : grouped}
      figureSize={18}
    />
  );
}

export type ReadingItem = {
  key: string;
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  lead?: ReactNode;
  icon?: ComponentType<LucideProps>;
};

/** Readings as a row of cards, the first fact of a screen: an icon and label, the figure, and a line under it. */
export function ReadingCards({ items, label }: { items: readonly ReadingItem[]; label: string }) {
  return (
    <dl
      aria-label={label}
      className="m-0 grid w-full grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
    >
      {items.map((r) => (
        <div
          key={r.key}
          className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-rule bg-(--color-bg-surface) px-4 pt-3.5 pb-4"
        >
          <dt className="flex min-w-0 items-center gap-2 t-small-m text-ink-2">
            {r.icon && (
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600"
              >
                <r.icon size={14} strokeWidth={1.75} />
              </span>
            )}
            <span className="truncate">{r.label}</span>
          </dt>
          <div className="flex min-w-0 flex-col gap-0.5">
            <dd className="m-0 flex min-w-0 items-center gap-2">
              {r.lead}
              <span className="truncate text-[20px] leading-7 font-medium tracking-[-0.02em] text-ink tabular-nums">
                {r.value}
              </span>
            </dd>
            {r.sub && <dd className="m-0 line-clamp-2 t-small text-ink-3">{r.sub}</dd>}
          </div>
        </div>
      ))}
    </dl>
  );
}

/** A row of readings that open a screen, a rule between each: a label, the figure and a line under it. */
export function Readings({ items, label }: { items: readonly ReadingItem[]; label: string }) {
  return (
    <dl aria-label={label} className="m-0 grid w-full grid-cols-2 gap-x-6 gap-y-5 md:flex md:gap-6">
      {items.map((r, i) => (
        <Fragment key={r.key}>
          {i > 0 && (
            <span aria-hidden className="hidden w-px shrink-0 self-stretch bg-rule md:block" />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <dt className="t-small text-ink-3">{r.label}</dt>
            <dd className="m-0 flex min-w-0 items-center gap-2">
              {r.lead}
              <span className="truncate t-figure-m text-ink">{r.value}</span>
            </dd>
            {r.sub && <dd className="m-0 truncate t-small text-ink-2">{r.sub}</dd>}
          </div>
        </Fragment>
      ))}
    </dl>
  );
}

/** Reading cards while they load. */
export function ReadingCardsSkeleton({ n = 5 }: { n?: number }) {
  return (
    <div aria-hidden className="grid w-full grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className="flex flex-col gap-3 rounded-xl border border-rule bg-(--color-bg-surface) px-4 pt-3.5 pb-4"
        >
          <Skel w={90} h={24} />
          <Skel w={120} h={22} />
          <Skel w={140} h={12} />
        </div>
      ))}
    </div>
  );
}

/** Readings while they load. */
export function ReadingsSkeleton({ n = 5 }: { n?: number }) {
  return (
    <div aria-hidden className="grid w-full grid-cols-2 gap-6 md:flex">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex flex-1 flex-col gap-2">
          <Skel w={70} h={11} />
          <Skel w={110} h={18} />
          <Skel w={130} h={11} />
        </div>
      ))}
    </div>
  );
}

/** The one line that replaces a comparison when there is nobody to compare with. */
export function OneLine({
  icon: Icon,
  children,
  className,
}: {
  icon?: ComponentType<LucideProps>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cx(
        "m-0 flex items-start gap-2 px-2 py-2 t-body text-ink-2 text-pretty",
        className,
      )}
    >
      {Icon && (
        <Icon size={14} strokeWidth={1.75} aria-hidden className="mt-[3px] shrink-0 text-ink-3" />
      )}
      <span>{children}</span>
    </p>
  );
}

/** A Moment under a chart: its diamond, when, what, and a line about it. */
export function MomentItem({
  when,
  title,
  about,
}: {
  when: string;
  title: ReactNode;
  about?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className="size-2 shrink-0 rotate-45 rounded-[1.5px] bg-(--color-text-secondary)"
        />
        <span className="truncate t-small text-ink-3">{when}</span>
      </span>
      <span className="truncate t-body-m text-ink">{title}</span>
      {about && <span className="truncate t-small text-ink-3">{about}</span>}
    </div>
  );
}
