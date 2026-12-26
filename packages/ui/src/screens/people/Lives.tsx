import { useMemo, useState } from "react";
import { cx, Person, rowRing, Stretch, Avatar, useReportClock } from "../../ds";
import { LifeLines } from "../../drawings";
import { grouped } from "../../format";
import { januaries, lifeOf, type Row } from "./lines";
import { percent } from "./words";

/** What every part of the list shares: the weeks of the drawing, its one scale and the columns. */
export type Sheet = {
  weeksStart: number;
  weeks: number;
  max: number;
  window: [number, number] | undefined;
  columns: { window: string; reviews: boolean; all: boolean };
};

export type Opens = {
  href: (id: number) => string | undefined;
  onOpen: (id: number) => void;
};

const ROW = 52;

export function LivesHead({ first, sheet }: { first: string; sheet: Sheet }) {
  const years = sheet.columns.all ? januaries(sheet.weeksStart, sheet.weeks) : [];
  const wide = Math.max(1, Math.ceil(years.length / 12));
  const narrow = wide * Math.max(1, Math.ceil(years.length / wide / 4));
  return (
    <div
      aria-hidden
      className="flex h-8.5 items-center gap-4 border-b border-line-default px-6 type-small-13 text-tertiary max-sm:hidden"
    >
      <span className="w-50 shrink-0">{first}</span>
      {sheet.columns.all ? (
        <span className="@container relative h-4.5 min-w-0 flex-1">
          {years.map(
            (j, i) =>
              i % wide === 0 && (
                <span
                  key={j.year}
                  className={cx(
                    "absolute top-px pl-1 type-label-12",
                    i % narrow !== 0 && "@max-sm:hidden",
                  )}
                  style={{ left: `${(j.week / Math.max(1, sheet.weeks - 1)) * 100}%` }}
                >
                  {j.year}
                </span>
              ),
          )}
        </span>
      ) : (
        <span className="min-w-0 flex-1">
          Every week since {new Date(sheet.weeksStart * 1000).getUTCFullYear()}
        </span>
      )}
      {sheet.columns.all && <span className="w-18 shrink-0 text-right">All commits</span>}
      <span className="w-22 shrink-0 text-right">{sheet.columns.window}</span>
      {sheet.columns.reviews && <span className="w-18 shrink-0 text-right">Reviews</span>}
    </div>
  );
}

const named = (row: Row) => (row.you ? "You" : row.name);

/** A row a person: who, their Life as one line beside it, and their numbers. The drawing is the list. */
export function LivesRows({
  rows,
  sheet,
  beads = false,
  label,
  href,
  onOpen,
}: Opens & { rows: readonly Row[]; sheet: Sheet; beads?: boolean; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const { offset } = useReportClock();
  const lives = useMemo(
    () => rows.map((r) => lifeOf(r, sheet.weeks, offset)),
    [rows, sheet.weeks, offset],
  );
  const grid = useMemo(
    () => (sheet.columns.all ? januaries(sheet.weeksStart, sheet.weeks).map((j) => j.week) : []),
    [sheet.weeksStart, sheet.weeks, sheet.columns.all],
  );
  const reviews = sheet.columns.reviews;
  return (
    <div className="relative max-sm:hidden">
      <ul aria-label={label}>
        {rows.map((r) => (
          <li
            key={r.id}
            data-active={active === r.id || undefined}
            onPointerEnter={() => setActive(r.id)}
            onPointerLeave={() => setActive(null)}
            className={cx(
              "relative flex h-13 items-center gap-4 px-6 data-[active]:bg-surface-hover",
              rowRing,
            )}
          >
            <span className="flex w-50 shrink-0">
              <Person
                name={r.name}
                login={r.login}
                who={r.you ? "you" : "somebody"}
                size={32}
                detail={r.folders.slice(0, 2).join(", ")}
                href={href(r.id)}
                stretch
              />
            </span>
            <span className="min-w-0 flex-1" />
            {sheet.columns.all && (
              <span className="w-18 shrink-0 text-right type-body-14 text-secondary">
                <span className="sr-only">All commits </span>
                {grouped(r.commits)}
              </span>
            )}
            <span className="flex w-22 shrink-0 items-baseline justify-end gap-1.5 whitespace-nowrap">
              <span className="sr-only">{sheet.columns.window} </span>
              {r.inWindow > 0 ? (
                <>
                  {sheet.columns.window !== "Share" && (
                    <span className="type-body-14 text-primary">{grouped(r.inWindow)}</span>
                  )}
                  {sheet.columns.all && (
                    <span className="w-11 text-right type-small-13 text-tertiary">
                      {percent(r.share)}
                    </span>
                  )}
                </>
              ) : (
                <span className="type-body-14 text-tertiary">–</span>
              )}
            </span>
            {reviews && (
              <span
                className={cx(
                  "w-18 shrink-0 text-right type-body-14",
                  r.reviews ? "text-secondary" : "text-tertiary",
                )}
              >
                <span className="sr-only">Reviews </span>
                {r.reviews ? grouped(r.reviews) : "–"}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div
        className="pointer-events-none absolute inset-y-0 left-60"
        style={{ right: !sheet.columns.all ? 128 : reviews ? 304 : 216 }}
      >
        <div className="pointer-events-auto">
          <LifeLines
            label={label}
            people={lives}
            start={new Date(sheet.weeksStart * 1000).toISOString().slice(0, 10)}
            max={sheet.max}
            rowHeight={ROW}
            grid={grid}
            window={sheet.window}
            beads={beads}
            active={active === null ? null : { person: String(active) }}
            onHover={(target) => setActive(target ? Number(target.person) : null)}
            onSelect={(target) => onOpen(Number(target.person))}
          />
        </div>
      </div>
    </div>
  );
}

/** The same list on a phone: the name and the Window's commits over each line. */
export function PhoneLives({
  rows,
  sheet,
  label,
  href,
}: {
  rows: readonly Row[];
  sheet: Sheet;
  label: string;
  href: Opens["href"];
}) {
  return (
    <ul aria-label={label} className="sm:hidden">
      {rows.map((r) => (
        <li
          key={r.id}
          className={cx("relative flex gap-3 border-t border-line-subtle px-4 py-3.5", rowRing)}
        >
          <Avatar
            login={r.login}
            name={r.name}
            size={40}
            className={r.you ? "ring-2 ring-data-you" : ""}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-center gap-2 type-body-16-medium">
              <Stretch
                href={href(r.id)}
                className={cx("min-w-0 flex-1 truncate", r.you ? "text-you" : "text-primary")}
              >
                {named(r)}
              </Stretch>
              <span className="text-primary">{grouped(r.inWindow)}</span>
            </div>
            <span className="truncate type-body-14 text-secondary">
              {r.folders.slice(0, 2).join(", ")}
            </span>
            <LifeLines
              label={`${named(r)}: commits a week`}
              people={[{ ...lifeOf(r, sheet.weeks), last: undefined }]}
              start={new Date(sheet.weeksStart * 1000).toISOString().slice(0, 10)}
              max={sheet.max}
              rowHeight={30}
              width={306}
              quiet
              still
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
