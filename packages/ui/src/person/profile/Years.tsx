import { useMemo, useState } from "react";
import type { Achievement } from "@commitscape/data";
import { cx } from "../../ds";
import { dayName, MONTHS, num } from "../../drawings/format";
import { Rings } from "../../drawings/Rings";
import { ringsSoftened } from "../../drawings/rings-geometry";
import { Head, More } from "../parts";
import { ready, word, type Loaded } from "../words";
import { missingWords, ringsFinding, ringYears, yearWords, type Year } from "./model";

const WIDTH = 240;
const SLOT = WIDTH / 12;
const PHONE_YEARS = 5;

/** A year as twelve bars on the scale of every year, the fullest of it solid. */
export function MonthBars({ months, scale }: { months: readonly number[]; scale: number }) {
  const top = Math.max(...months);
  return (
    <svg
      viewBox={`0 0 ${WIDTH} 25`}
      preserveAspectRatio="none"
      className="block h-6.25 w-full"
      aria-hidden
    >
      {months.map((v, i) => {
        if (v <= 0) return null;
        const h = Math.max(1.5, (v / scale) * 23);
        return (
          <rect
            key={MONTHS[i]}
            x={i * SLOT + 2}
            y={24 - h}
            width={SLOT - 4}
            height={h}
            rx={1.5}
            className="fill-data-you"
            opacity={v === top ? 1 : 0.38}
          />
        );
      })}
      <path d={`M0 24.5H${WIDTH}`} className="stroke-line-default" />
    </svg>
  );
}

function span(years: readonly Year[]): string {
  const newest = years[0];
  if (!newest) return "";
  const from = new Date(newest.from * 1000);
  const to = new Date(newest.to * 1000);
  return ` A year runs from ${dayName(from)} to ${dayName(to)}, so its last column holds both ends.`;
}

/** A person's years as rings beside the same years as a table of months. A year and its row light up together. */
export function Years({
  years,
  achievements,
  joined,
  contributions,
  inPrivate = false,
  missing,
}: {
  years: readonly Year[];
  achievements: Loaded<Achievement[]>;
  joined: string;
  contributions: number;
  /** Private work is counted in them. */
  inPrivate?: boolean;
  missing?: readonly number[];
}) {
  const [active, setActive] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const finding = ringsFinding(years);
  const softened = useMemo(() => ringsSoftened(ringYears(years)), [years]);
  const words = yearWords(years, ready(achievements) ? achievements : [], joined);
  const scale = Math.max(1, ...years.flatMap((y) => y.months));
  return (
    <div className="grid grid-cols-1 gap-10 px-6 py-7 max-sm:gap-4 max-sm:px-4 max-sm:py-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:items-center xl:gap-16">
      <div className="mx-auto flex w-full max-w-119 justify-center min-[1800px]:max-w-148">
        <div className="w-full max-sm:hidden min-[1800px]:hidden">
          <Rings
            years={ringYears(years)}
            size={420}
            tone="you"
            months
            label="Your contributions, a ring a year"
            active={active}
            onActive={setActive}
          />
        </div>
        <div className="hidden w-full min-[1800px]:block">
          <Rings
            years={ringYears(years)}
            size={540}
            tone="you"
            months
            label="Your contributions, a ring a year"
            active={active}
            onActive={setActive}
          />
        </div>
        <div className="w-full sm:hidden">
          <Rings
            years={ringYears(years)}
            size={326}
            tone="you"
            label="Your contributions, a ring a year"
            active={active}
            onActive={setActive}
          />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <Head
          level="lead"
          title={finding.title}
          note={
            <>
              {finding.note}
              <span className="max-sm:hidden">
                {softened && " Widths are softened, so one huge month cannot hide the rest."}
                {` The rows say which month: the fullest of each year is solid.${finding.thisYear}`}
              </span>
            </>
          }
        />
        <table className="w-full border-collapse text-left max-sm:hidden">
          <caption className="sr-only">Contributions by year and month</caption>
          <thead>
            <tr className="h-5.5">
              <th scope="col" className="w-14 pl-2.5">
                <span className="sr-only">Year</span>
              </th>
              <th scope="col" className="w-60 font-normal min-[1800px]:w-96">
                <span className="sr-only">Months</span>
                <span
                  aria-hidden
                  className="grid grid-cols-12 text-center type-label-12 text-tertiary"
                >
                  {MONTHS.map((m) => (
                    <span key={m}>{m.charAt(0)}</span>
                  ))}
                </span>
              </th>
              <th
                scope="col"
                className="w-17 pl-4 text-right type-label-12 font-normal text-tertiary"
              >
                all
              </th>
              <th scope="col" className="pl-4">
                <span className="sr-only">What happened</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {years.map((y, i) => (
              <tr
                key={y.year}
                onPointerEnter={() => setActive(y.year)}
                onPointerLeave={() => setActive(null)}
                className={cx(
                  "h-7.5",
                  (active === null ? i === 0 : active === y.year) && "bg-surface-selected",
                )}
              >
                <th
                  scope="row"
                  className={cx(
                    "rounded-l-md pl-2.5 text-left",
                    i === 0
                      ? "type-body-14-medium text-primary"
                      : "type-body-14 font-normal text-secondary",
                  )}
                >
                  {y.year}
                </th>
                <td className="p-0">
                  <MonthBars months={y.months} scale={scale} />
                  <span className="sr-only">
                    {y.months.map((v, m) => `${MONTHS[m]} ${num(v)}`).join(", ")}
                  </span>
                </td>
                <td
                  className={cx(
                    "pl-4 text-right text-primary tabular-nums",
                    i === 0 ? "type-body-14-medium" : "type-body-14",
                  )}
                >
                  {num(y.total)}
                </td>
                <td className="rounded-r-md py-1 pl-4 type-small-13 text-secondary">
                  {words.get(y.year) ?? ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="type-small-13 text-tertiary max-sm:hidden">
          {`${num(contributions)} contributions in all${inPrivate ? ", private ones too: others see fewer" : ""}.`}
          {span(years)}
          {missingWords(missing)}
        </p>
      </div>
      <div className="-mx-4 flex flex-col gap-3 border-t border-line-default px-4 pt-4 sm:hidden">
        <Head title="Which month" note={`The fullest of each year is solid.${finding.thisYear}`} />
        <ul className="m-0 flex list-none flex-col p-0">
          {(all ? years : years.slice(0, PHONE_YEARS)).map((y) => (
            <li key={y.year} className="flex h-12 items-center gap-4">
              <span className="w-10 shrink-0 type-body-16 text-primary">{y.year}</span>
              <span className="min-w-0 flex-1">
                <MonthBars months={y.months} scale={scale} />
              </span>
              <span className="w-12 shrink-0 text-right type-body-16 text-primary tabular-nums">
                {num(y.total)}
              </span>
            </li>
          ))}
        </ul>
        {years.length > PHONE_YEARS && (
          <More onClick={() => setAll((a) => !a)}>
            {all ? "Fewer years" : `All ${word(years.length)} years`}
          </More>
        )}
      </div>
    </div>
  );
}
