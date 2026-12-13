import { Fragment, type ComponentType, type ReactNode } from "react";
import type { LucideProps } from "lucide-react";
import { ShareBar, type Part } from "../sheet/marks";
import { Swatch, cx } from "../sheet/atoms";
import { Skel } from "../sheet/states";
import { fill, type Mark } from "../sheet/tones";
import { compact, grouped, share } from "../format";

export type ShareItem = {
  key: string;
  label: ReactNode;
  value: number;
  tone?: Mark;
  colour?: string;
};

/** A composition: one bar in the categories' colours, then a row each with its number and share. */
export function ShareList({
  items,
  total,
  short = false,
  label,
}: {
  items: readonly ShareItem[];
  total?: number;
  short?: boolean;
  label: string;
}) {
  const whole = total ?? items.reduce((s, i) => s + i.value, 0);
  const parts: Part[] = items.map((i) => ({
    value: i.value,
    tone: i.tone,
    colour: i.colour,
    label: typeof i.label === "string" ? i.label : undefined,
  }));
  return (
    <div className="flex w-full flex-col gap-4">
      <ShareBar parts={parts} height={10} />
      <div role="list" aria-label={label} className="flex flex-col">
        {items.map((i) => (
          <div role="listitem" key={i.key} className="flex h-[30px] items-center gap-2">
            <Swatch tone={i.tone} colour={i.colour ?? (i.tone ? fill(i.tone) : undefined)} />
            <span className="min-w-0 flex-1 truncate t-body text-ink">{i.label}</span>
            <span className="w-14 text-end t-body font-medium text-ink tabular-nums">
              {short ? compact(i.value) : grouped(i.value)}
            </span>
            <span className="w-12 text-end t-body text-ink-3 tabular-nums">
              {share(i.value, whole)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export type ReadingItem = {
  key: string;
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  lead?: ReactNode;
};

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

/** A numbered Moment under a chart: its pin, when, what, and a line about it. */
export function MomentItem({
  n,
  when,
  title,
  about,
}: {
  n: number;
  when: string;
  title: ReactNode;
  about?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center gap-2">
        <span className="inline-grid size-[18px] shrink-0 place-items-center rounded-full border-[1.25px] border-ink text-[10.5px] leading-none font-semibold text-ink">
          {n}
        </span>
        <span className="truncate t-small text-ink-3">{when}</span>
      </span>
      <span className="truncate t-body-m text-ink">{title}</span>
      {about && <span className="truncate t-small text-ink-3">{about}</span>}
    </div>
  );
}
