import type { ReactNode } from "react";
import type { PullBoard, PullSize, PullWaits } from "@commitscape/data";
import { ChevronRight } from "@untitledui/icons";
import { Stems, Steps, type Step } from "../drawings";
import { Button, cx, PaneHeader, Person, PhonePullRow, ringInside, Size, SkeletonRow } from "../ds";
import { grouped } from "../format";
import { checksOf } from "./board";
import {
  cycleLead,
  folderFinding,
  lateFinding,
  monthFinding,
  monthsOf,
  SIZE_RANGE,
  sizeFinding,
  STEP_NAMES,
} from "./cycle";
import type { PullLinks } from "./links";
import { took, waited } from "./time";

const HOUR = 3600;
const FOLDERS_SHOWN = 5;

const SAMPLE: Record<PullSize, number> = { xs: 1, s: 10, m: 50, l: 250, xl: 1000 };

export function stepsOf(waits: PullWaits): Step[] {
  return waits.steps.flatMap((s) =>
    s.median === null
      ? []
      : [
          {
            id: s.stage,
            name: STEP_NAMES[s.stage] ?? s.stage,
            median: s.median / HOUR,
            ...(s.before?.median !== null && s.before?.median !== undefined
              ? {
                  was: s.before.median / HOUR,
                  before: s.before.waits.map((w) => w / HOUR),
                }
              : {}),
            waits: s.waits.map((w) => w / HOUR),
            total: s.n,
          },
        ],
  );
}

const both = (desk: string, phone: string) => (
  <>
    <span className="max-sm:hidden">{desk}</span>
    <span className="sm:hidden">{phone}</span>
  </>
);

function Bar({ value, most }: { value: number; most: number }) {
  return (
    <span
      aria-hidden
      className="block h-2 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-data-track max-sm:h-1.5"
    >
      <span
        className="block h-full rounded-[2px] bg-data-amount-4"
        style={{ width: `max(3px, ${(value / most) * 100}%)` }}
      />
    </span>
  );
}

export type CycleViewProps = {
  waits: PullWaits;
  window: string;
  board?: PullBoard | null | undefined;
  links: PullLinks;
  now: number;
  allUnreviewed?: string | undefined;
  tabs?: ReactNode;
};

/** How long pull requests take here: every wait of each step on one clock, what makes it longer, the months, and the open ones waiting longer than that. */
export function CycleView({
  waits,
  window,
  board,
  links,
  now,
  allUnreviewed,
  tabs,
}: CycleViewProps) {
  const lead = cycleLead(waits, window);
  const size = sizeFinding(waits);
  const sizes = waits.sizes.filter((s) => s.median !== null);
  const most = Math.max(1, ...sizes.map((s) => s.median ?? 0));
  const shownFolders =
    waits.folders.length > FOLDERS_SHOWN + 1
      ? [...waits.folders.slice(0, FOLDERS_SHOWN), ...waits.folders.slice(-1)]
      : waits.folders;
  const slowest = Math.max(1, ...waits.folders.map((f) => f.median));
  const months = monthsOf(waits);
  const late = lateFinding(waits.late);
  const folder = folderFinding(waits);
  const usual = waits.steps.find((s) => s.stage === "pickup")?.before?.median ?? null;
  const rowOf = (n: number) => board?.rows.find((r) => r.number === n);
  const unreviewed = board?.rows.filter((r) => r.reviewers.length === 0 && !r.draft).length ?? 0;
  const steps = stepsOf(waits);
  const all =
    allUnreviewed && unreviewed > 0
      ? { label: `All ${grouped(unreviewed)} without a review`, href: allUnreviewed }
      : null;
  return (
    <div className="flex flex-col divide-y divide-line-default sm:min-h-[calc(100dvh-4.25rem)]">
      <section className="flex flex-col gap-5 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-4">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">{lead.title}</h2>
          <p className="type-body-14 text-secondary">
            {both(lead.note, lead.short)}
            {waits.reading &&
              ` Worked out from the ${grouped(waits.reading.have)} pull requests read so far.`}
          </p>
        </div>
        <div className="-mx-4 sm:hidden">{tabs}</div>
        {steps.length > 0 && (
          <Steps
            label="How long each step of a pull request took, step by step"
            steps={steps}
            labelWidth={232}
            rowHeight={92}
            width={1150}
          />
        )}
      </section>

      {(sizes.length > 0 || waits.folders.length > 0) && (
        <div className="flex flex-col divide-y divide-line-default max-sm:order-3 lg:flex-row lg:divide-x lg:divide-y-0">
          {sizes.length > 0 && (
            <section className="flex flex-col gap-4 p-6 max-sm:px-4 lg:w-160 lg:shrink-0">
              <PaneHeader
                title={both(size.title, size.short.title)}
                note={both(size.note, size.short.note)}
              />
              <ul className="flex flex-col">
                {sizes.map((s) => (
                  <li
                    key={s.size}
                    className="flex h-11 items-center gap-4 border-b border-line-subtle max-sm:h-auto max-sm:flex-wrap max-sm:gap-x-4 max-sm:gap-y-1.5 max-sm:border-b-0 max-sm:py-2"
                  >
                    <span className="w-13 shrink-0 max-sm:hidden">
                      <Size lines={SAMPLE[s.size]} />
                    </span>
                    <span className="w-22 shrink-0 type-small-13 text-secondary max-sm:w-auto max-sm:flex-1 max-sm:type-body-16 max-sm:text-primary max-sm:first-letter:uppercase">
                      {SIZE_RANGE[s.size].row}
                    </span>
                    <span className="flex flex-1 max-sm:order-last max-sm:basis-full">
                      <Bar value={s.median as number} most={most} />
                    </span>
                    <span className="w-20 shrink-0 text-right type-body-14 text-primary max-sm:w-auto">
                      {took(s.median as number)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {waits.folders.length > 0 && (
            <section className="flex min-w-0 flex-1 flex-col gap-4 p-6 max-sm:px-4">
              <PaneHeader
                title={both(folder.title, folder.short)}
                note={both(
                  "Opened to first review, slowest folders first, and the fastest.",
                  "Opened to first review, the slowest folders and the fastest.",
                )}
              />
              <ul className="flex flex-col">
                {shownFolders.map((f, i) => (
                  <li
                    key={f.folder}
                    className="flex h-9 items-center gap-4 border-b border-line-subtle max-sm:h-auto max-sm:flex-wrap max-sm:gap-y-1.5 max-sm:border-b-0 max-sm:py-2"
                  >
                    <span
                      dir="rtl"
                      title={f.folder}
                      className={cx(
                        "w-2/5 shrink-0 truncate text-left text-primary max-sm:w-auto max-sm:flex-1 max-sm:type-body-16",
                        i < 2 ? "type-body-14-medium" : "type-body-14",
                      )}
                    >
                      <bdi>{f.folder || "the root"}</bdi>
                    </span>
                    <span className="flex flex-1 max-sm:order-last max-sm:basis-full">
                      <Bar value={f.median} most={slowest} />
                    </span>
                    <span className="w-16 shrink-0 text-right type-body-14 text-primary max-sm:w-auto">
                      {took(f.median)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {months.length > 1 && (
        <section className="flex flex-col gap-5 p-6 max-sm:hidden">
          <PaneHeader
            title={monthFinding(months)}
            note={
              usual !== null
                ? `The wait for a first review by the month a pull request was opened. The dashed line is the ${took(usual)} of the year before.`
                : "The wait for a first review by the month a pull request was opened."
            }
          />
          <Stems
            label="The wait for a first review, month by month"
            marks={months.map((m) => ({
              label: m.label,
              name: m.name,
              value: m.median,
              words: took(m.median),
            }))}
            line={usual}
          />
        </section>
      )}

      {board?.read !== false && (
        <section className="flex flex-col gap-3 px-6 pt-6 pb-4 max-sm:order-2 max-sm:px-4">
          <PaneHeader
            title={both(late.title, late.short.title)}
            note={both(late.note, late.short.note)}
          >
            {all && (
              <a
                href={all.href}
                className={cx(
                  "flex h-5.5 shrink-0 items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:hidden",
                  ringInside,
                )}
              >
                {all.label}
                <ChevronRight size={16} className="text-tertiary" aria-hidden />
              </a>
            )}
          </PaneHeader>
          {waits.late.longest.length > 0 && (
            <>
              <ul className="flex flex-col divide-y divide-line-subtle max-sm:hidden">
                {waits.late.longest.map((p) => (
                  <li key={p.number} data-row="" className="relative flex h-11 items-center gap-3">
                    <span className="w-13 shrink-0 type-small-13 text-tertiary">#{p.number}</span>
                    <a
                      href={links.pull(p.number)}
                      title={p.title}
                      className={cx(
                        "min-w-0 flex-1 truncate type-body-14 text-primary no-underline hov:underline",
                        ringInside,
                      )}
                    >
                      {p.title}
                    </a>
                    <span
                      title={p.folders[0]}
                      className="w-28 shrink-0 truncate type-small-13 text-secondary max-lg:hidden"
                    >
                      {p.folders[0] ?? ""}
                    </span>
                    <span className="w-35 shrink-0 max-md:hidden">
                      {p.author && <Person name={p.author} login={p.author} size={20} />}
                    </span>
                    <span className="w-10 shrink-0 text-right type-body-14 text-primary">
                      {waited(now - p.createdAt)}
                    </span>
                    <span className="flex w-22 shrink-0 justify-end">
                      <Button size="xs" href={links.pull(p.number)}>
                        Review
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="-mx-4 divide-y divide-line-subtle sm:hidden">
                {waits.late.longest.map((p) => {
                  const row = rowOf(p.number);
                  return (
                    <PhonePullRow
                      key={p.number}
                      number={p.number}
                      title={p.title}
                      author={p.author ?? "someone"}
                      checks={row ? checksOf(row).state : "none"}
                      waiting={waited(now - p.createdAt)}
                      href={links.pull(p.number)}
                    />
                  );
                })}
              </div>
            </>
          )}
          {all && (
            <a
              href={all.href}
              className={cx(
                "flex h-11 items-center gap-1 pl-7 type-body-16-medium text-primary no-underline sm:hidden",
                ringInside,
              )}
            >
              {all.label}
              <ChevronRight size={16} className="text-tertiary" aria-hidden />
            </a>
          )}
        </section>
      )}
    </div>
  );
}

export function CycleSkeletonView() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex flex-col divide-y divide-line-default"
    >
      <div className="flex flex-col gap-4 px-6 pt-7 pb-6 max-sm:px-4">
        <span className="block h-7 w-105 max-w-full rounded-[3px] bg-data-track" />
        <span className="block h-4 w-150 max-w-full rounded-[3px] bg-data-track" />
        <SkeletonRow shape="chart" />
        <SkeletonRow shape="chart" />
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
