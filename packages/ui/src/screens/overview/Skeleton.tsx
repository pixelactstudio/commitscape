import { cx } from "../../ds";
import { mono } from "../../drawings/curve";
import type { Point } from "../../drawings/math";

export const Bar = ({ className }: { className: string }) => (
  <span aria-hidden className={cx("block shrink-0 rounded-sm bg-data-track", className)} />
);

export function FindingsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-22.25 gap-3 border-b border-line-subtle px-6 pt-4">
          <Bar className="mt-1 size-4 rounded-full!" />
          <span className="flex flex-1 flex-col gap-2.5">
            <Bar className="mt-0.5 h-3 w-52.5 max-w-full" />
            <Bar className="h-2.5 w-64 max-w-full" />
            <Bar className="h-2.5 w-30" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function FactsSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col gap-3.5">
      {["w-15", "w-20", "w-11", "w-21", "w-14"].map((w) => (
        <div key={w} className="flex gap-3">
          <span className="w-24 shrink-0 pt-1">
            <Bar className={cx("h-3", w)} />
          </span>
          <span className="flex flex-col gap-2 pt-1">
            <Bar className="h-3 w-20" />
            <Bar className="h-2.5 w-37.5" />
          </span>
        </div>
      ))}
    </div>
  );
}

const ROWS = [
  [9, 9, 40],
  [30, 11, 53],
  [61, 14, 42],
  [92, 14, 59],
  [126, 18, 48],
  [164, 22, 37],
  [206, 25, 54],
  [260, 38, 43],
  [350, 86, 60],
  [410, 60, 49],
] as const;

const bump = (i: number, j: number, amp: number) =>
  amp * (0.45 + 0.3 * Math.sin(i * 0.55 + j * 2.3) + 0.25 * Math.sin(i * 1.1 + j));

/** The hills' places before they are read: faint shapes, each on the line where its row will stand. */
export function HillsSkeleton() {
  return (
    <div aria-hidden className="flex h-120 gap-3 max-sm:h-66">
      <div className="relative w-18 shrink-0">
        {ROWS.map(([y, , w]) => (
          <span
            key={y}
            className="absolute left-0 block h-2 rounded-sm bg-data-track"
            style={{ top: `${(y / 430) * 100}%`, width: w }}
          />
        ))}
      </div>
      <svg viewBox="0 0 680 430" preserveAspectRatio="none" className="min-w-0 flex-1">
        {ROWS.map(([y, amp], j) => {
          const base = y + 10;
          const points: Point[] = Array.from({ length: 16 }, (_, i) => [
            (680 * i) / 15,
            base - 4 - Math.max(0, bump(i, j, amp)),
          ]);
          return (
            <path
              key={y}
              d={`${mono(points)}L680 ${base}L0 ${base}Z`}
              className="fill-data-track"
            />
          );
        })}
      </svg>
      <div className="relative w-6 shrink-0">
        {ROWS.map(([y]) => (
          <span
            key={y}
            className="absolute right-0 block h-2 w-6 rounded-sm bg-data-track"
            style={{ top: `${(y / 430) * 100}%` }}
          />
        ))}
      </div>
    </div>
  );
}

const Metrics = () => (
  <div className="grid grid-cols-2 border-b border-line-default sm:flex">
    {["Commits", "People", "Lines added", "Pull requests merged"].map((label) => (
      <div
        key={label}
        className="flex h-22 flex-1 flex-col gap-1 pt-4 pl-6 max-sm:h-21 max-sm:pl-4"
      >
        <span className="type-body-14 text-secondary">{label}</span>
        <span className="flex h-8 items-center">
          <Bar className="h-4.5 w-21" />
        </span>
      </div>
    ))}
  </div>
);

/** The Overview while its answers come: the page's final shape, with no words that could turn out wrong. */
export function OverviewSkeleton({ name }: { name?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the Overview">
      <div className="flex flex-col gap-4 border-b border-line-default px-6 py-7 max-sm:px-4 xl:flex-row xl:items-end xl:gap-8">
        <div className="flex flex-1 flex-col gap-3">
          {name ? (
            <p className="text-primary type-title-36">{name}</p>
          ) : (
            <Bar className="h-9 w-40" />
          )}
          <Bar className="h-3 w-110 max-w-full" />
        </div>
        <div className="flex gap-8 max-sm:hidden">
          {["w-22", "w-10", "w-12", "w-18"].map((w) => (
            <span key={w} className="flex flex-col gap-2.5">
              <Bar className={cx("h-3", w)} />
              <Bar className="h-2.5 w-22" />
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-col border-b border-line-default xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <Metrics />
          <div className="flex flex-col gap-5 p-6 max-sm:p-4">
            <div className="flex flex-col gap-3">
              <Bar className="h-4.5 w-72.5 max-w-full" />
              <Bar className="h-3 w-107.5 max-w-full" />
            </div>
            <HillsSkeleton />
          </div>
        </div>
        <div className="flex flex-col border-line-default max-xl:border-t max-sm:hidden sm:max-xl:flex-row xl:w-85 xl:border-l">
          <div className="flex min-w-0 flex-1 flex-col xl:flex-none">
            <p className="px-6 pt-6 pb-2 text-primary type-heading-16">Look at first</p>
            <FindingsSkeleton />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3.5 border-line-default p-6 xl:flex-none xl:border-t">
            <p className="text-primary type-heading-16">About</p>
            <FactsSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}
