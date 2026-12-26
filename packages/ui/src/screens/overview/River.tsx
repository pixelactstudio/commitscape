import { useContext, useMemo } from "react";
import { ChevronRight } from "@untitledui/icons";
import type { Landscape, River as Data } from "@commitscape/data";
import {
  PaneHeader,
  Person,
  Pressable,
  ringInside,
  rowRing,
  Stretch,
  cx,
  useReportClock,
} from "../../ds";
import { River, type RiverPerson } from "../../drawings";
import { textWidth } from "../../drawings/format";
import { dayAt } from "../../format";
import { LoginsContext } from "../../reader";
import { useTo } from "../../entityLink";
import * as to from "../../to";
import { useKept } from "./Drawing";
import { isoDay } from "./series";
import { grouped, inSpan, MANY_PEOPLE, percent, riverWords, namer, type Span } from "./words";

const band = (from: number, until: number | null, people: number) =>
  `${grouped(people)} with ${until === null ? `over ${from - 1}` : from === until ? "one" : `${from} to ${until}`}`;

const botsOf = (landscape: Landscape) =>
  Math.max(0, landscape.now.commits - landscape.river.commits);

function streamsOf(
  river: Data,
  landscape: Landscape,
  you: number | null,
  kept: ReturnType<typeof useKept>,
  last: number,
): RiverPerson[] {
  const who = namer(you);
  const series = (key: string, counts: number[]) =>
    kept(key, {
      base: landscape.first_day,
      length: last - landscape.first_day + 1,
      from: landscape.first_day,
      to: last,
      periods: { ...landscape.periods, counts },
    });
  if (river.people > MANY_PEOPLE)
    return river.bands
      .filter((b) => b.people > 0)
      .map((b) => ({
        id: `band:${b.from}`,
        name: band(b.from, b.to, b.people),
        days: series(`band:${b.from}`, b.counts),
      }));
  const out: RiverPerson[] = river.rows.map((r) => ({
    id: String(r.person.id),
    name: who(r.person),
    days: series(`person:${r.person.id}`, r.counts),
    you: r.person.id === you,
  }));
  if (river.others)
    out.push({
      id: "others",
      name: `${grouped(river.others.people)} others`,
      days: series("others", river.others.counts),
      others: river.others.people,
    });
  return out;
}

function AllPeople({ people, className }: { people: number; className: string }) {
  const { href } = useTo();
  return (
    <Pressable
      href={href({ screen: "people", id: undefined })}
      className={cx(
        "items-center gap-1 self-start rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:min-h-12 max-sm:gap-1.5 max-sm:type-body-16-medium",
        ringInside,
        className,
      )}
    >
      All {grouped(people)} authors
      <ChevronRight size={16} className="text-tertiary max-sm:size-4.5" aria-hidden />
    </Pressable>
  );
}

/** A repository one person wrote: the finding and who, where a river of one band would only say it again. */
export function OnlyAuthor({
  landscape,
  you,
  span,
}: {
  landscape: Landscape;
  you: number | null;
  span: Span;
}) {
  const { href } = useTo();
  const logins = useContext(LoginsContext);
  const { now } = useReportClock();
  const words = riverWords(landscape.river, you, span, now, botsOf(landscape));
  const only = landscape.river.rows[0];
  return (
    <section
      aria-labelledby="river-title"
      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 p-6 max-sm:px-4"
    >
      <PaneHeader id="river-title" title={words.title} note={words.note} />
      {only && (
        <Person
          name={only.person.name}
          login={only.person.login ?? logins.get(only.person.id)}
          who={only.person.id === you ? "you" : "somebody"}
          size={32}
          detail={only.folders.map((f) => f.folder.replace(/\/$/, "")).join(", ")}
          href={href(to.person(only.person.id))}
        />
      )}
    </section>
  );
}

export function RiverPane({
  landscape,
  you,
  span,
  active,
  onActive,
}: {
  landscape: Landscape;
  you: number | null;
  span: Span;
  active: string | null;
  onActive: (person: string | null) => void;
}) {
  const { go } = useTo();
  const kept = useKept();
  const { now, offset } = useReportClock();
  const river = landscape.river;
  const words = riverWords(river, you, span, now, botsOf(landscape));
  const unit = landscape.periods.step === "month" ? "month" : "week";
  const huge = river.people > MANY_PEOPLE;
  const note = huge
    ? `Commits a ${unit}, by how many each person made ${inSpan[span]}.`
    : river.people === 0
      ? `Commits a ${unit} by person.`
      : `Commits a ${unit} by person. The river is widest where the ${unit} was busiest, ${grouped(river.most)} ${river.most === 1 ? "commit" : "commits"}.`;
  const end = dayAt(landscape.to, offset);
  const streams = useMemo(
    () => streamsOf(landscape.river, landscape, you, kept, end),
    [landscape, you, kept, end],
  );
  const widest = Math.ceil(Math.max(0, ...streams.map((s) => textWidth(s.name)))) + 28;
  const open = (target: { person: string }) => {
    const id = Number(target.person);
    if (Number.isInteger(id)) go(to.person(id));
  };
  const drawn = {
    people: streams,
    start: isoDay(landscape.first_day),
    label: `${words.title}. ${note}`,
    period: unit,
    onSelect: open,
    active: active === null ? null : { person: active },
    onHover: (target: { person: string } | null) => onActive(target?.person ?? null),
  } as const;
  return (
    <section
      aria-labelledby="river-title"
      className="flex min-w-0 flex-1 flex-col gap-5 p-6 max-sm:gap-4 max-sm:px-4"
    >
      <div className="flex items-start gap-4">
        <PaneHeader
          id="river-title"
          title={words.title}
          note={
            <>
              <span className="max-xl:hidden">{note}</span>
              <span className="xl:hidden">Commits a {unit} by person.</span>
            </>
          }
          className="min-w-0 flex-1"
        />
        {river.people > 0 && <AllPeople people={river.people} className="hidden sm:max-xl:flex" />}
      </div>
      <div className="max-sm:hidden">
        <River {...drawn} height={268} labelWidth={huge ? 164 : 110} />
      </div>
      <div className="sm:hidden">
        <River {...drawn} height={212} labelWidth={huge ? Math.max(130, widest) : 90} width={358} />
      </div>
      {river.people > 0 && <AllPeople people={river.people} className="flex sm:hidden" />}
    </section>
  );
}

export function WhoList({
  landscape,
  you,
  span,
  active,
  onActive,
  column = false,
  hideWide = false,
}: {
  landscape: Landscape;
  you: number | null;
  span: Span;
  active: string | null;
  onActive: (person: string | null) => void;
  column?: boolean;
  hideWide?: boolean;
}) {
  const { href } = useTo();
  const logins = useContext(LoginsContext);
  const { now } = useReportClock();
  const river = landscape.river;
  const words = riverWords(river, you, span, now, botsOf(landscape));
  const id = column ? "who-title-side" : "who-title";
  return (
    <section
      aria-labelledby={id}
      className={cx(
        "flex flex-col gap-3 border-line-default p-6 max-sm:hidden",
        column ? "max-xl:hidden" : "shrink-0 max-xl:pt-0 xl:w-85 xl:border-l",
        hideWide && "xl:hidden",
      )}
    >
      <PaneHeader id={id} title={words.list} note={words.note} className="max-xl:sr-only" />
      <ul
        data-list
        className="flex flex-col max-xl:grid max-xl:grid-flow-col max-xl:grid-cols-2 max-xl:grid-rows-3 max-xl:gap-x-6"
      >
        {river.rows.slice(0, 6).map((row) => {
          const id = row.person.id;
          return (
            <li
              key={id}
              data-active={active === String(id) || undefined}
              onPointerEnter={() => onActive(String(id))}
              onPointerLeave={() => onActive(null)}
              onFocus={() => onActive(String(id))}
              onBlur={() => onActive(null)}
              className={cx(
                "relative flex min-h-11.5 items-center gap-2 hov:bg-surface-hover data-[active]:bg-surface-hover",
                rowRing,
              )}
            >
              <Stretch
                href={href(to.person(id))}
                className="flex min-w-0 flex-1 items-center self-stretch py-1"
              >
                <Person
                  name={row.person.name}
                  login={row.person.login ?? logins.get(id)}
                  who={id === you ? "you" : "somebody"}
                  size={32}
                  detail={row.folders.map((f) => f.folder.replace(/\/$/, "")).join(", ")}
                  wrap
                  className="text-left"
                />
              </Stretch>
              <span className="shrink-0 type-body-14 text-primary">
                {grouped(row.commits)}
                <span className="sr-only"> commits</span>
              </span>
              <span className="w-9 shrink-0 text-right type-small-13 text-tertiary">
                {row.share < 0.1 && river.people > MANY_PEOPLE
                  ? `${(row.share * 100).toFixed(1)}%`
                  : percent(row.share)}
              </span>
            </li>
          );
        })}
      </ul>
      {river.people > 0 && <AllPeople people={river.people} className="flex max-xl:hidden" />}
    </section>
  );
}
