import { useMemo, type ReactNode } from "react";
import { Plus, XClose } from "@untitledui/icons";
import {
  Button,
  cx,
  IconButton,
  NotReadYet,
  PaneHeader,
  PhoneChoice,
  Pressable,
  RepositoryTile,
  type NotReadShape,
} from "../ds";
import {
  AgeLayers,
  ApartMark,
  ApartTracks,
  CodeIsle,
  HowFarApart,
  PeopleCircles,
  pilePeak,
  ReleasePile,
  waitDensity,
  WaitSpread,
  WeekHill,
  weekPeak,
} from "../drawings";
import { grouped } from "../format";
import {
  ageBins,
  ageFinding,
  amount,
  apartData,
  apartFinding,
  commitsFinding,
  landFinding,
  leadOf,
  measures,
  numberRows,
  peopleFinding,
  percent,
  releaseFinding,
  reviewFinding,
  STATE_WORDS,
  subOf,
  valueWords,
  wait,
  wordRows,
  type Measure,
  type NumberRow,
  type Side,
  type WordRow,
} from "./model";

export type CompareViewProps = {
  sides: Side[];
  /** The moment the numbers are true for, in Unix seconds. */
  at: number;
  oldBefore: number;
  onRemove?: (index: number) => void;
  /** On a phone, which of the others stands beside the first when there are more than two. */
  beside?: number;
  onBeside?: (index: number) => void;
  /** Stands at the foot of the page on a phone. */
  footer?: ReactNode;
};

const SEEDS = [12, 21, 5, 33];

const pending = (side: Side) =>
  side.state === "reading" || side.state === "queued" || side.state === "unread";

function tileWeeks(side: Side): number[] | null {
  if (side.state !== "ready" && side.state !== "reading") return null;
  if (!side.series) return side.state === "ready" ? [] : null;
  return side.series.step === "week"
    ? side.series.values.slice(-52)
    : side.series.values.slice(-12).flatMap((v) => [v / 4, v / 4, v / 4, v / 4]);
}

function ByRoom({ wide, phone }: { wide: ReactNode; phone: ReactNode }) {
  return (
    <>
      <div className="max-sm:hidden">{wide}</div>
      <div className="sm:hidden">{phone}</div>
    </>
  );
}

const noTide = (side: Side) =>
  side.numbers.releases === null ? "Its releases were not read" : "No stable release yet";

function Absent({ side, shape, words }: { side: Side; shape: NotReadShape; words: string }) {
  if (pending(side)) return <NotReadYet shape={shape} />;
  return (
    <p className="flex h-30 items-center justify-center rounded-lg border border-line-default px-4 text-center type-small-13 text-tertiary">
      {side.state === "ready" ? words : STATE_WORDS[side.state]}
    </p>
  );
}

function Lead({ sides }: { sides: Side[] }) {
  return (
    <div className="flex flex-col gap-1 border-b border-line-default px-6 pt-7 pb-6 max-sm:border-b-0 max-sm:px-4 max-sm:pt-2 max-sm:pb-4">
      <h2 className="type-title-28 text-balance text-primary">{leadOf(sides)}</h2>
      <p className="type-body-14 text-secondary max-sm:hidden">{subOf(sides)}</p>
      <p className="type-body-14 text-secondary sm:hidden">{subOf(sides, true)}</p>
    </div>
  );
}

function Who({
  side,
  mark,
  onRemove,
  compact,
}: {
  side: Side;
  mark?: number;
  onRemove?: () => void;
  compact?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <RepositoryTile weeks={tileWeeks(side)} size={32} />
      <div className="flex min-w-0 flex-1 flex-col">
        {!compact && side.owner && (
          <span className="truncate type-small-13 text-tertiary">{side.owner}</span>
        )}
        <h3 className={cx("flex min-w-0 items-center gap-1.5", compact && "min-h-8")}>
          {side.href ? (
            <Pressable
              href={side.href}
              title={side.id}
              className="min-w-0 rounded-sm type-heading-16 wrap-anywhere text-primary no-underline hov:underline focused:outline-2 focused:outline-offset-2 focused:outline-primary"
            >
              {side.name}
            </Pressable>
          ) : (
            <span title={side.id} className="min-w-0 type-heading-16 wrap-anywhere text-primary">
              {side.name}
            </span>
          )}
          {mark !== undefined && <ApartMark mark={mark} />}
        </h3>
      </div>
      {onRemove && (
        <IconButton
          icon={XClose}
          label={`Take ${side.name} out`}
          size="xs"
          className="max-sm:size-11"
          onClick={onRemove}
        />
      )}
    </div>
  );
}

function TakeOut({ side, onRemove }: { side: Side; onRemove?: () => void }) {
  if (!onRemove) return null;
  return (
    <Button variant="tertiary" size="lg" className="-ml-4 max-w-full self-start" onClick={onRemove}>
      <span className="block truncate">Take {side.name} out</span>
    </Button>
  );
}

/** The first is the line everything is measured from, so only the others can be taken out, and it when it cannot be read. */
const removal = (
  side: Side,
  index: number,
  onRemove: CompareViewProps["onRemove"],
): (() => void) | undefined =>
  onRemove && (index > 0 || side.state !== "ready") ? () => onRemove(index) : undefined;

function Cell({
  side,
  value,
  unit,
  short,
  children,
}: {
  side: Side;
  value: string;
  unit: string;
  /** The unit as it is said on a phone. */
  short: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 max-sm:gap-2">
      <p className="flex items-baseline gap-1.5 max-sm:hidden">
        <span className="type-heading-20 text-primary tabular-nums">{value}</span>
        <span className="truncate type-small-13 text-secondary">{unit}</span>
      </p>
      <p className="flex items-baseline gap-1.5 sm:hidden">
        <span className="min-w-0 flex-1 truncate type-body-14-medium text-primary">
          {side.name}
        </span>
        <span className="type-body-14-medium whitespace-nowrap text-primary tabular-nums">
          {value}
        </span>
        <span className="type-body-14 whitespace-nowrap text-secondary">{short}</span>
      </p>
      {children}
    </div>
  );
}

function Band({
  id,
  title,
  note,
  phoneNote = note,
  children,
}: {
  id: string;
  title: string;
  note: string;
  phoneNote?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid grid-cols-1 gap-x-8 gap-y-5 border-b border-line-default p-6 sm:grid-cols-2 lg:grid-cols-[262px_minmax(0,1fr)_minmax(0,1fr)] max-sm:gap-y-4 max-sm:p-4 max-sm:pb-6"
    >
      <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
        <h3 id={id} className="type-heading-16 text-balance text-primary">
          {title}
        </h3>
        <p className="type-small-13 text-secondary max-sm:hidden">{note}</p>
        <p className="type-body-14 text-secondary sm:hidden">{phoneNote}</p>
      </div>
      {children}
    </section>
  );
}

/** A number of a side as the head of its cell, or why there is none. */
const shown = (side: Side, key: Measure, oldBefore: number) =>
  valueWords(
    side,
    measures(oldBefore).find((m) => m.key === key)!,
  ).text;

function Bands({ sides, at, oldBefore }: { sides: Side[]; at: number; oldBefore: number }) {
  const hill = Math.max(1, ...sides.map((s) => (s.series ? weekPeak(s.series.values) : 0)));
  const peers = useMemo(() => sides.map((s) => s.people.map((p) => p.commits)), [sides]);
  const commits = useMemo(
    () => sides.map((s) => s.people.reduce((n, p) => n + p.commits, 0)),
    [sides],
  );
  const lands = useMemo(
    () =>
      sides.flatMap((s, i) =>
        s.numbers.lines ? [{ lines: s.numbers.lines, seed: SEEDS[i]! }] : [],
      ),
    [sides],
  );
  const bins = useMemo(() => sides.map((s) => ageBins(s.age, at)), [sides, at]);
  const densities = useMemo(
    () => sides.map((s) => (s.reviews?.waits.length ? waitDensity(s.reviews.waits) : null)),
    [sides],
  );
  const densest = Math.max(0.001, ...densities.flatMap((d) => (d ? [Math.max(...d)] : [])));
  const piled = Math.max(
    1,
    ...sides.map((s) => (s.tide ? pilePeak(s.tide.waiting, s.tide.releases) : 0)),
  );
  const mostCommits = Math.max(1, ...commits);

  return (
    <>
      {sides.some((s) => s.series) && (
        <Band id="compare-commits" {...commitsFinding(sides)} phoneNote="Each week of three years.">
          {sides.map((s) => {
            const draw = (height: number, width: number) =>
              s.series ? (
                <WeekHill
                  values={s.series.values}
                  from={s.series.from}
                  step={s.series.step}
                  max={hill}
                  height={height}
                  width={width}
                  label={`${s.name}: ${shown(s, "commits", oldBefore)} commits in 12 months, ${s.series.step} by ${s.series.step}`}
                />
              ) : (
                <Absent side={s} shape="hills" words="Its weeks were not read" />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "commits", oldBefore)}
                unit={`${s.numbers.commits === 1 ? "commit" : "commits"} in 12 months`}
                short="in 12 months"
              >
                <ByRoom wide={draw(120, 412)} phone={draw(84, 358)} />
              </Cell>
            );
          })}
        </Band>
      )}
      {sides.some((s) => s.people.length) && (
        <Band id="compare-people" {...peopleFinding(sides)}>
          {sides.map((s, i) => {
            const mine = s.people.find((p) => p.you);
            const faint = mine && mine.commits < 0.05 * commits[i]! ? ", you are the blue one" : "";
            const draw = (height: number, width: number, trim: boolean) =>
              s.people.length ? (
                <PeopleCircles
                  people={s.people}
                  peers={peers}
                  height={height}
                  trim={trim}
                  width={width}
                  label={`${s.name}: ${s.peopleTotal} ${s.peopleTotal === 1 ? "person" : "people"}, a circle each as large as their commits`}
                />
              ) : (
                <Absent
                  side={s}
                  shape="land"
                  words={
                    s.numbers.people === 0
                      ? "Nobody committed in 12 months"
                      : "Its people were not read"
                  }
                />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "people", oldBefore)}
                unit={`${s.numbers.people === 1 ? "person" : "people"} in 12 months${faint}`}
                short={s.numbers.people === 1 ? "person" : "people"}
              >
                <ByRoom
                  wide={draw(168, 412, false)}
                  phone={draw(150 * Math.max(0.6, commits[i]! / mostCommits) + 20, 358, true)}
                />
              </Cell>
            );
          })}
        </Band>
      )}
      {sides.some((s) => s.numbers.lines) && (
        <Band id="compare-land" {...landFinding(sides)} phoneNote={landFinding(sides, true).note}>
          {sides.map((s, i) => {
            const lines = s.numbers.lines;
            const gone = s.numbers.withoutActiveOwner;
            const of = lines
              ? `of ${amount(lines)} ${lines === 1 ? "line" : "lines"}`
              : "of its lines";
            const draw = (height: number, width: number, trim: boolean, lean: number) =>
              lines ? (
                <CodeIsle
                  lines={lines}
                  unowned={gone}
                  seed={SEEDS[i]!}
                  peers={lands}
                  lean={lean}
                  height={height}
                  trim={trim}
                  width={width}
                  label={`${s.name}: ${gone === null ? of : `${percent(gone)} ${of} have no Active owner`}`}
                />
              ) : (
                <Absent side={s} shape="land" words="Its lines were not counted" />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "withoutActiveOwner", oldBefore)}
                unit={gone === null ? of : `${of} with no Active owner`}
                short={of}
              >
                <ByRoom
                  wide={draw(184, 412, false, i ? 0.49 : 0.34)}
                  phone={draw(164, 358, true, i ? 0.49 : 0.36)}
                />
              </Cell>
            );
          })}
        </Band>
      )}
      {sides.some((s) => s.age.length) && (
        <Band
          id="compare-age"
          {...ageFinding(sides, oldBefore)}
          phoneNote={ageFinding(sides, oldBefore, true).note}
        >
          {sides.map((s, i) => {
            const draw = (width: number, labelWidth: number) =>
              s.age.length ? (
                <AgeLayers
                  bins={bins[i]!}
                  labelWidth={labelWidth}
                  height={labelWidth > 100 ? 148 : 150}
                  width={width}
                  label={`${s.name}: its lines by the year they were written`}
                />
              ) : (
                <Absent side={s} shape="strata" words="The age of its lines was not read" />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "oldCode", oldBefore)}
                unit={`written before ${oldBefore}`}
                short={`before ${oldBefore}`}
              >
                <ByRoom wide={draw(412, 92)} phone={draw(358, 106)} />
              </Cell>
            );
          })}
        </Band>
      )}
      {sides.some((s) => s.reviews) && (
        <Band
          id="compare-reviews"
          {...reviewFinding(sides)}
          phoneNote={reviewFinding(sides, true).note}
        >
          {sides.map((s, i) => {
            const r = s.reviews;
            const density = densities[i];
            const median = s.numbers.firstReview;
            const draw = (height: number, width: number, compact: boolean) =>
              r && density && median !== null ? (
                <WaitSpread
                  density={density}
                  waits={r.waits}
                  median={median}
                  withinDay={r.withinDay}
                  max={densest}
                  height={height}
                  width={width}
                  compact={compact}
                  label={`${s.name}: half of its pull requests had a first review within ${wait(median)}`}
                />
              ) : (
                <Absent
                  side={s}
                  shape="hills"
                  words={r ? "No pull request had a review" : "Its pull requests were not read"}
                />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "firstReview", oldBefore)}
                unit={r ? `the median of ${grouped(r.pulls)} pull requests` : "median wait"}
                short="median"
              >
                <ByRoom wide={draw(120, 412, false)} phone={draw(88, 358, true)} />
              </Cell>
            );
          })}
        </Band>
      )}
      {sides.some((s) => s.tide) && (
        <Band
          id="compare-releases"
          {...releaseFinding(sides)}
          phoneNote="Commits pile up until a release takes them."
        >
          {sides.map((s) => {
            const tide = s.tide;
            const draw = (height: number, width: number) =>
              tide ? (
                <ReleasePile
                  waiting={tide.waiting}
                  releases={tide.releases}
                  firstDay={tide.firstDay}
                  max={piled}
                  height={height}
                  width={width}
                  label={`${s.name}: commits waiting for a release on each day of 12 months`}
                />
              ) : (
                <Absent side={s} shape="hills" words={noTide(s)} />
              );
            return (
              <Cell
                key={s.id}
                side={s}
                value={shown(s, "releases", oldBefore)}
                unit={`${s.numbers.releases === 1 ? "release" : "releases"} in 12 months`}
                short="in 12 months"
              >
                <ByRoom wide={draw(120, 412)} phone={draw(84, 358)} />
              </Cell>
            );
          })}
        </Band>
      )}
    </>
  );
}

function NumberTable({
  sides,
  rows,
  phone = false,
}: {
  sides: Side[];
  rows: NumberRow[];
  phone?: boolean;
}) {
  return (
    <table className="w-full table-fixed border-collapse">
      <caption className="sr-only">Every number of each repository</caption>
      <thead>
        <tr className={phone ? "h-8" : "h-7.5"}>
          <th scope="col">
            <span className="sr-only">Number</span>
          </th>
          {sides.map((s) => (
            <th
              key={s.id}
              scope="col"
              title={s.id}
              className="w-24 truncate pl-3 text-right type-body-14-medium text-primary"
            >
              {s.name}
            </th>
          ))}
          {!phone && (
            <th scope="col" className="w-28 truncate pl-3 text-right type-small-13 text-tertiary">
              {sides[1]!.name} is
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={cx("border-t border-line-subtle", phone ? "h-12" : "h-10")}>
            <th scope="row" className={cx("text-left font-normal", !phone && "truncate")}>
              <span className={cx("type-body-14", phone ? "text-secondary" : "text-primary")}>
                {r.name}
              </span>
              {!phone && <span className="ml-1.5 type-small-13 text-tertiary">{r.note}</span>}
            </th>
            {r.values.map((v, i) => (
              <td
                key={sides[i]!.id}
                className={cx(
                  "pl-3 text-right whitespace-nowrap tabular-nums",
                  v.known ? "type-body-14 text-primary" : "type-small-13 text-tertiary",
                )}
              >
                {v.text}
              </td>
            ))}
            {!phone && (
              <td className="pl-3 text-right type-small-13 whitespace-nowrap text-secondary">
                {r.times}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function EveryNumber({ sides, oldBefore }: { sides: Side[]; oldBefore: number }) {
  const rows = numberRows(sides, oldBefore);
  const half = Math.ceil(rows.length / 2);
  return (
    <section
      aria-labelledby="compare-numbers"
      className="flex flex-col gap-3 border-b border-line-default p-6 pb-5 max-sm:p-4"
    >
      <PaneHeader
        as="h3"
        id="compare-numbers"
        title="Every number"
        note={
          <>
            <span className="max-sm:hidden">The furthest apart first. </span>
            Nothing is added up to a score.
          </>
        }
      />
      <div className="grid gap-x-14 lg:grid-cols-2 max-sm:hidden">
        <NumberTable sides={sides} rows={rows.slice(0, half)} />
        <NumberTable sides={sides} rows={rows.slice(half)} />
      </div>
      <div className="sm:hidden">
        <NumberTable sides={sides} rows={rows} phone />
      </div>
    </section>
  );
}

function Dot({ status }: { status: NonNullable<WordRow["cells"][number]["status"]> }) {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden className="shrink-0">
      {status === "active" ? (
        <circle cx="4" cy="4" r="4" className="fill-primary" />
      ) : status === "quiet" ? (
        <>
          <circle cx="4" cy="4" r="3.25" strokeWidth="1.5" className="stroke-status-watch" />
          <path d="M4 .75a3.25 3.25 0 0 1 0 6.5z" className="fill-status-watch" />
        </>
      ) : (
        <circle cx="4" cy="4" r="3.25" strokeWidth="1.5" className="stroke-status-act" />
      )}
    </svg>
  );
}

function Word({ cell }: { cell: WordRow["cells"][number] }) {
  const tone =
    cell.kind === "you" ? "text-you" : cell.kind === "none" ? "text-tertiary" : "text-primary";
  return (
    <span className={cx("inline-flex max-w-full items-center gap-1.5 type-body-14", tone)}>
      {cell.status && <Dot status={cell.status} />}
      {cell.href ? (
        <Pressable
          href={cell.href}
          className="truncate rounded-sm text-you no-underline max-sm:whitespace-normal hov:underline focused:outline-2 focused:outline-offset-2 focused:outline-primary"
        >
          {cell.text}
        </Pressable>
      ) : (
        <span className="truncate max-sm:whitespace-normal">{cell.text}</span>
      )}
    </span>
  );
}

function PhoneWords({ sides, rows, other }: { sides: Side[]; rows: WordRow[]; other: number }) {
  return (
    <table className="w-full table-fixed border-collapse">
      <caption className="sr-only">
        {sides[0]!.name} and {sides[other]!.name} in words
      </caption>
      <tbody>
        {rows
          .filter((r) => r.label !== "Last commit")
          .map((r, i) => (
            <tr key={r.label} className={cx("h-13", i > 0 && "border-t border-line-subtle")}>
              <td className="w-30 text-left">
                <span className="sr-only">{sides[0]!.name}: </span>
                <Word cell={r.cells[0]!} />
              </td>
              <th scope="row" className="text-center type-small-13 font-normal text-secondary">
                {r.short}
              </th>
              <td className="w-30 text-right">
                <span className="sr-only">{sides[other]!.name}: </span>
                <Word cell={r.cells[other]!} />
              </td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function InWords({ sides, at, other }: { sides: Side[]; at: number; other: number }) {
  const rows = wordRows(sides, at);
  const two = sides.length === 2;
  return (
    <section aria-labelledby="compare-words" className="flex flex-col gap-3 p-6 pb-4 max-sm:p-4">
      <h3 id="compare-words" className="type-heading-16 text-primary">
        In words
      </h3>
      <table className="w-full table-fixed border-collapse max-sm:hidden">
        <thead className={two ? "sr-only" : undefined}>
          <tr className="h-7.5">
            <th scope="col" className={two ? "w-[294px]" : "w-47.5"}>
              <span className="sr-only">What</span>
            </th>
            {sides.map((s, i) => (
              <th
                key={s.id}
                scope="col"
                className={cx(
                  "text-left type-body-14-medium wrap-anywhere text-primary",
                  two && i === 0 && "w-[calc((100%-262px)/2)]",
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  {s.name}
                  {!two && <ApartMark mark={i} />}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="h-10 border-t border-line-subtle">
              <th scope="row" className="text-left type-body-14 font-normal text-secondary">
                {r.label}
              </th>
              {r.cells.map((c, i) => (
                <td key={sides[i]!.id} className="pr-4">
                  <Word cell={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sm:hidden">
        <PhoneWords sides={sides} rows={rows} other={other} />
      </div>
      {sides.length === 4 && (
        <p className="type-body-14 text-secondary sm:hidden">Four is the most.</p>
      )}
    </section>
  );
}

function PairHeads({ sides, onRemove }: Pick<CompareViewProps, "sides" | "onRemove">) {
  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-4 border-b border-line-default px-6 py-5 lg:grid-cols-[262px_minmax(0,1fr)_minmax(0,1fr)] max-sm:gap-x-5 max-sm:px-4 max-sm:pt-0 max-sm:pb-6">
      <div className="col-span-2 flex flex-col gap-1 lg:col-span-1 max-sm:hidden">
        <p className="type-body-14-medium text-primary">One scale in every row</p>
        <p className="type-small-13 text-secondary">
          What is twice as tall or as wide is twice as much, on both sides.
        </p>
      </div>
      {sides.map((s, i) => (
        <div key={s.id} className="flex min-w-0 flex-col gap-2.5">
          <div className="max-sm:hidden">
            <Who side={s} onRemove={removal(s, i, onRemove)} />
          </div>
          <div className="sm:hidden">
            <Who side={s} onRemove={removal(s, i, onRemove)} compact />
          </div>
          {s.state !== "ready" ? (
            <p role="status" className="type-body-14 text-secondary">
              {STATE_WORDS[s.state]}
            </p>
          ) : (
            s.description && (
              <p className="type-body-14 text-secondary max-sm:hidden">{s.description}</p>
            )
          )}
        </div>
      ))}
    </div>
  );
}

const weeksNote = (side: Side) =>
  side.series
    ? `up to ${grouped(Math.round(weekPeak(side.series.values)))} a ${side.series.step}`
    : undefined;

function OwnHill({
  side,
  height,
  width,
  note,
}: {
  side: Side;
  height: number;
  width: number;
  note?: string;
}) {
  return side.series ? (
    <WeekHill
      values={side.series.values}
      from={side.series.from}
      step={side.series.step}
      max={Math.max(1, weekPeak(side.series.values))}
      height={height}
      width={width}
      note={note}
      label={`${side.name}: commits ${side.series.step} by ${side.series.step}, ${weeksNote(side)}`}
    />
  ) : (
    <Absent side={side} shape="hills" words="Its weeks were not read" />
  );
}

function ApartHeads({ sides, onRemove }: Pick<CompareViewProps, "sides" | "onRemove">) {
  return (
    <div
      className={cx(
        "grid grid-cols-2 border-b border-line-default max-sm:hidden [&>*]:border-l [&>*]:border-line-default [&>*:first-child]:border-l-0",
        sides.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4",
      )}
    >
      {sides.map((s, i) => (
        <div key={s.id} className="flex min-w-0 flex-col gap-4 px-6 py-5">
          <Who side={s} mark={i} onRemove={removal(s, i, onRemove)} />
          <p
            className={cx(
              "type-body-14 text-secondary",
              sides.length === 3 ? "min-h-10" : "min-h-15",
            )}
          >
            {s.state === "ready" ? s.description : STATE_WORDS[s.state]}
          </p>
          <OwnHill
            side={s}
            height={112}
            width={sides.length === 3 ? 351 : 251}
            note={weeksNote(s)}
          />
        </div>
      ))}
    </div>
  );
}

function Several(props: CompareViewProps) {
  const { sides, at, oldBefore, onRemove, onBeside } = props;
  const base = sides[0]!;
  const beside = Math.min(sides.length - 1, Math.max(1, props.beside ?? 1));
  const other = sides[beside]!;
  const data = useMemo(() => apartData(sides, oldBefore), [sides, oldBefore]);
  const names = useMemo(() => sides.map((s) => s.name), [sides]);
  return (
    <>
      <div className="sm:hidden">
        {sides.length > 2 && (
          <div className="px-4 pb-5">
            <div className="rounded-xl bg-surface-sunken p-1">
              <PhoneChoice
                label="Which one stands beside the first"
                value={String(beside)}
                options={sides.slice(1).map((s, i) => ({ value: String(i + 1), label: s.name }))}
                onChange={(v) => onBeside?.(Number(v))}
              />
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-5 border-b border-line-default px-4 pb-6">
          {[base, other].map((s, k) => {
            const i = k ? beside : 0;
            return (
              <div key={s.id} className="flex min-w-0 flex-col gap-2.5">
                <Who side={s} mark={i} compact />
                <OwnHill side={s} height={84} width={171} />
                <p className="type-body-14 text-secondary">
                  {s.state === "ready" ? weeksNote(s) : STATE_WORDS[s.state]}
                </p>
                <TakeOut side={s} onRemove={removal(s, i, onRemove)} />
              </div>
            );
          })}
        </div>
      </div>
      <ApartHeads sides={sides} onRemove={onRemove} />
      {(data.rows.length > 0 || data.alone.length > 0) && (
        <section
          aria-labelledby="compare-apart"
          className="flex flex-col gap-5 border-b border-line-default p-6 max-sm:gap-3 max-sm:p-4"
        >
          <div className="max-sm:hidden">
            <PaneHeader
              lead
              id="compare-apart"
              title={data.rows.length ? apartFinding(sides) : "Nothing to measure yet"}
              note={`${base.name} is the line. Left of it is less, right is more, and every row uses the same scale of times. The furthest rows come first.`}
            />
          </div>
          <div className="flex flex-col gap-1 sm:hidden">
            <h3 className="type-heading-20 text-primary">How far apart</h3>
            <p className="type-body-14 text-secondary">
              {base.name} is the upright line. The scale is the same for all{" "}
              {sides.length === 3 ? "three" : "four"}.
            </p>
          </div>
          {data.rows.length > 0 && (
            <>
              <div className="max-sm:hidden">
                <HowFarApart
                  rows={data.rows}
                  names={names}
                  labelWidth={206}
                  valueWidth={84}
                  pad={56}
                  tickGap={66}
                  width={1150}
                  label={`How far the others are from ${base.name}`}
                />
              </div>
              <div className="flex flex-col gap-2 sm:hidden">
                <p className="flex flex-wrap gap-x-4 gap-y-1">
                  {names.slice(1).map((n, i) => (
                    <span
                      key={n}
                      className="inline-flex items-center gap-1 type-body-14 text-secondary"
                    >
                      <ApartMark mark={i + 1} />
                      {n}
                    </span>
                  ))}
                </p>
                <ApartTracks rows={data.rows} names={names} chosen={beside} />
              </div>
            </>
          )}
          {data.alone.length > 0 && (
            <p className="type-small-13 text-tertiary">
              Only {base.name}’s are read so far: {data.alone.join(", ")}.
            </p>
          )}
          {data.outside.length > 0 && (
            <ul className="flex flex-col gap-1">
              {data.outside.map((o) => (
                <li key={o.name} className="type-small-13 text-tertiary">
                  {o.name}, not measured from {base.name}: {o.words}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <InWords sides={sides} at={at} other={beside} />
    </>
  );
}

/** Two to four repositories side by side: two as six questions on one scale, three and four as how far each is from the first. Nothing is added up to a score. */
export function CompareView(props: CompareViewProps) {
  const { sides, at, oldBefore, onRemove, footer } = props;
  return (
    <div className="flex w-full min-w-0 flex-col">
      <Lead sides={sides} />
      {sides.length === 2 ? (
        <>
          <PairHeads sides={sides} onRemove={onRemove} />
          <Bands sides={sides} at={at} oldBefore={oldBefore} />
          <EveryNumber sides={sides} oldBefore={oldBefore} />
          <InWords sides={sides} at={at} other={1} />
        </>
      ) : (
        <Several {...props} />
      )}
      {footer && <div className="px-4 pb-6 sm:hidden">{footer}</div>}
    </div>
  );
}

/** A comparison still coming, in the shape it will have, with only the names the address holds. */
export function CompareLoading({ names }: { names: string[] }) {
  const bar = "block rounded-[3px] bg-data-track";
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex w-full flex-col">
      <div className="flex flex-col gap-2.5 border-b border-line-default px-6 pt-8 pb-7 max-sm:px-4">
        <span className={cx(bar, "h-6 w-140 max-w-full")} />
        <span className={cx(bar, "h-3 w-100 max-w-[80%]")} />
      </div>
      <div
        className={cx(
          "grid grid-cols-2 gap-x-8 gap-y-4 border-b border-line-default px-6 py-5 max-sm:px-4",
          names.length === 2 && "lg:grid-cols-[262px_minmax(0,1fr)_minmax(0,1fr)]",
          names.length === 3 && "lg:grid-cols-3",
          names.length === 4 && "lg:grid-cols-4",
        )}
      >
        {names.length === 2 && <span className="max-lg:hidden" />}
        {names.map((id) => (
          <div key={id} className="flex min-w-0 items-center gap-2.5">
            <RepositoryTile weeks={null} size={32} />
            <span className="truncate type-heading-16 text-primary">{id.split("/")[1] ?? id}</span>
          </div>
        ))}
      </div>
      {(["hills", "land", "strata"] as const).map((shape) => (
        <div
          key={shape}
          className="grid grid-cols-1 gap-x-8 gap-y-4 border-b border-line-default p-6 lg:grid-cols-[262px_minmax(0,1fr)_minmax(0,1fr)] max-sm:p-4"
        >
          <div className="flex flex-col gap-2">
            <span className={cx(bar, "h-4 w-52 max-w-full")} />
            <span className={cx(bar, "h-3 w-60 max-w-full")} />
          </div>
          <NotReadYet shape={shape} />
          <NotReadYet shape={shape} className="max-sm:hidden" />
        </div>
      ))}
    </div>
  );
}

/** Where nothing, or one repository, is chosen: what comparing shows and the way to add one. */
export function CompareStart({ names, onAdd }: { names: string[]; onAdd: () => void }) {
  return (
    <section
      aria-labelledby="compare-start"
      className="flex flex-col items-start gap-5 p-6 max-sm:p-4"
    >
      <PaneHeader
        lead
        id="compare-start"
        title={
          names.length === 1 ? `Compare ${names[0]} with another` : "Pick repositories to compare"
        }
        note="Two to four: who keeps each going, who makes its commits, how old its code is, how soon it answers and how often it releases. Nothing is added up to a score."
      />
      <Button variant="primary" icon={Plus} onClick={onAdd}>
        Add a repository
      </Button>
    </section>
  );
}
