import type { Responses, ReviewTrend, Signals, SignalPart, Signs, Vitals } from "@commitscape/data";
import { Check, ChevronRight, Minus } from "@untitledui/icons";
import type { ReactNode } from "react";
import {
  Avatar,
  cx,
  Fact,
  Notice,
  NotReadYet,
  PaneHeader,
  Presence,
  Pressable,
  ringInside,
  useReportClock,
} from "../../ds";
import { Growth, VitalSigns } from "../../drawings";
import { dayName } from "../../drawings/format";
import { grouped } from "../../format";
import type { Route } from "../../route";
import * as to from "../../to";
import { capital, inWords } from "../say";
import {
  answeredWords,
  checksOf,
  inHours,
  reviewAt,
  signsOf,
  signsTitle,
  span,
  standardsOf,
  STATES,
  stateTitle,
  stateWords,
} from "./model";

export type Part<T> = {
  data: T | null;
  missing: boolean;
  gathering: boolean;
  error: string | null;
};

export type VitalsViewProps = {
  name: string;
  vitals: Vitals;
  signs: Part<Signs>;
  signals: Part<Signals>;
  responses: Part<Responses>;
  trend?: ReviewTrend | null;
  licence: string | null;
  about?: string | null;
  allChecks: boolean;
  logins: ReadonlyMap<number, string>;
  href: (target: Partial<Route>) => string | undefined;
};

const CHECKS_SHOWN = 10;

const WRITTEN_BEFORE = "This Report was written before commitscape counted this.";

/** The Vitals page: whether it is kept, the signs over four years, and what others say of it. */
export function VitalsView(props: VitalsViewProps) {
  return (
    <div className="flex min-w-0 flex-col">
      <Kept {...props} />
      <SignsPane {...props} />
      <section
        aria-label="What Active means"
        className="border-b border-line-default px-4 py-6 sm:hidden"
      >
        <Meaning status={props.vitals.status} phone />
      </section>
      <Others {...props} />
    </div>
  );
}

function Kept({ name, vitals, trend, licence, logins, href }: VitalsViewProps) {
  const clock = useReportClock();
  const keep = vitals.maintainers;
  const review = trend?.read ? trend.months.at(-1) : undefined;
  const facts = [
    { value: grouped(keep.length), words: keep.length === 1 ? "Maintainer" : "Maintainers" },
    {
      value: grouped(vitals.releases.in_year),
      words: vitals.releases.in_year === 1 ? "release in 12 months" : "releases in 12 months",
    },
    ...(review
      ? [
          review.median === null
            ? { value: "Nobody", words: "reviewed in 12 months" }
            : { value: inHours(review.median), words: "first review, 12 months" },
        ]
      : []),
    ...(licence ? [{ value: licence, words: "licence" }] : []),
  ];
  const state = vitals.status === "abandoned" ? "gone" : vitals.status === "quiet" ? "quiet" : null;
  return (
    <div className="flex border-b border-line-default max-lg:flex-col">
      <section
        aria-labelledby="vitals-state"
        className="flex min-w-0 flex-1 flex-col gap-6 px-8 pt-9 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-6 max-sm:pb-5"
      >
        <div className="flex flex-col gap-2">
          <h2
            id="vitals-state"
            className="flex items-center gap-3.5 type-title-36 text-primary max-sm:gap-3"
          >
            {state ? (
              <Presence state={state} word={false} className="[&_svg]:size-4.5" />
            ) : (
              <span
                aria-hidden
                className={cx(
                  "size-4.5 shrink-0 max-sm:size-4",
                  vitals.status === "archived"
                    ? "rounded-[3px] bg-data-rest"
                    : "rounded-full bg-primary",
                )}
              />
            )}
            <span className="min-w-0 break-words">{stateTitle(name, vitals.status)}</span>
          </h2>
          <p className="max-w-140 type-body-14 text-primary max-sm:text-secondary">
            {stateWords(vitals, clock)}
          </p>
        </div>
        {keep.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <ul aria-label="Maintainers" className="m-0 flex list-none p-0">
              {keep.slice(0, 8).map((m, i) => {
                const face = (
                  <>
                    <Avatar
                      login={m.person.login ?? logins.get(m.person.id) ?? null}
                      name={m.person.name}
                      size={36}
                      className="ring-2 ring-surface-sheet max-sm:!size-10"
                    />
                    <span className="sr-only">{m.person.name}</span>
                  </>
                );
                return (
                  <li key={m.person.id} className={cx(i > 0 && "-ml-2")} title={m.person.name}>
                    <Pressable
                      href={href(to.person(m.person.id))}
                      className={cx("block cursor-pointer rounded-full", ringInside)}
                    >
                      {face}
                    </Pressable>
                  </li>
                );
              })}
            </ul>
            {href({ screen: "people", id: undefined }) && (
              <Pressable
                href={href({ screen: "people", id: undefined })}
                className={cx(
                  "flex items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline max-sm:hidden",
                  ringInside,
                )}
              >
                {keep.length === 1
                  ? "The one who keeps it"
                  : `The ${grouped(keep.length)} who keep it`}
                <ChevronRight size={16} className="text-tertiary" aria-hidden />
              </Pressable>
            )}
          </div>
        )}
        <dl className="m-0 grid auto-cols-fr grid-flow-col pt-2 max-sm:hidden">
          {facts.map((f) => (
            <div key={f.words} className="flex min-w-0 flex-col-reverse">
              <dt className="type-small-13 text-secondary">{f.words}</dt>
              <dd className="m-0 truncate type-figure-20 text-primary">{f.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section
        aria-label="What the word means"
        className="border-line-default px-6 py-7 max-lg:border-t max-sm:hidden lg:w-125 lg:border-l"
      >
        <Meaning status={vitals.status} />
      </section>
    </div>
  );
}

const scoredOn = (date: string, now: number) => {
  const day = new Date(date);
  return dayName(day, day.getUTCFullYear() !== new Date(now * 1000).getUTCFullYear());
};

function Meaning({ status, phone = false }: { status: Vitals["status"]; phone?: boolean }) {
  return (
    <div className="flex flex-col gap-3 max-sm:gap-4">
      {phone ? (
        <PaneHeader
          lead
          title={`What ${STATES.find((s) => s.state === status)!.word} means`}
          note="Counted from commits only. Nobody can set it by hand."
        />
      ) : (
        <h3 className="type-heading-16 text-primary">What the word means</h3>
      )}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {STATES.map((s) => {
          const current = s.state === status;
          return (
            <li
              key={s.state}
              aria-current={current || undefined}
              className={cx(
                "flex gap-3 rounded-lg px-3 py-2.5 max-sm:items-start max-sm:px-3.5 max-sm:py-3",
                current && "bg-surface-selected",
              )}
            >
              <span aria-hidden className="flex h-5 w-3 shrink-0 items-center justify-center">
                {s.state === "active" && <span className="size-2.5 rounded-full bg-primary" />}
                {s.state === "quiet" && <Presence state="quiet" word={false} />}
                {s.state === "abandoned" && <Presence state="gone" word={false} />}
                {s.state === "archived" && <span className="size-2 rounded-[1.5px] bg-data-rest" />}
              </span>
              <span className="flex min-w-0 flex-1 items-baseline gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-0">
                <span
                  className={cx(
                    "w-35 shrink-0 text-primary max-sm:w-auto",
                    current ? "type-body-14-medium" : "type-body-14",
                  )}
                >
                  {s.word}
                </span>
                <span className={cx("type-small-13", current ? "text-primary" : "text-secondary")}>
                  {s.means}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {!phone && (
        <p className="type-small-13 text-tertiary">
          It is counted from commits only. Nobody can set it by hand.
        </p>
      )}
    </div>
  );
}

function SignsPane({ signs, trend }: VitalsViewProps) {
  const data = signs.data;
  const reviews = data && trend !== undefined ? reviewAt(data.points, trend) : null;
  const drawn = data && data.points.length > 1 ? signsOf(data, reviews, false) : [];
  const phone = data && data.points.length > 1 ? signsOf(data, reviews, true) : [];
  const start = data?.points[0]
    ? new Date(data.points[0].at * 1000).toISOString().slice(0, 10)
    : "";
  const title = data ? signsTitle(data, reviews) : "Its life so far";
  const count = `${capital(inWords(drawn.length))} ${drawn.length === 1 ? "sign" : "signs"}`;
  return (
    <section
      aria-labelledby="vitals-signs"
      className="flex flex-col gap-3 border-b border-line-default px-6 pt-6 pb-5 max-sm:gap-4 max-sm:px-4"
    >
      <PaneHeader
        lead
        id="vitals-signs"
        title={title}
        note={
          drawn.length > 0 && data ? (
            <>
              <span className="max-sm:hidden">
                {`${count} ${span(data)}. The ring is a year ago, the dot is now. Each has its own scale, from zero.`}
              </span>
              <span className="sm:hidden">
                {`${count} ${span(data)}, each on its own scale from zero. The ring is a year ago.`}
              </span>
            </>
          ) : signs.missing ? (
            WRITTEN_BEFORE
          ) : signs.error ? (
            `The signs could not be read. ${signs.error}`
          ) : (
            "There is not enough history yet to draw how it moved."
          )
        }
      />
      {drawn.length > 0 ? (
        <>
          <div className="max-sm:hidden">
            <VitalSigns label={title} start={start} signs={drawn} yearAgo={data!.before} />
          </div>
          <div className="sm:hidden">
            <VitalSigns
              label={title}
              start={start}
              signs={phone}
              yearAgo={data!.before}
              width={358}
            />
          </div>
        </>
      ) : (
        <NotReadYet shape="river" className="h-60" />
      )}
    </section>
  );
}

function whyNot(signals: Signals, part: SignalPart): string {
  return signals.unavailable.find((u) => u.part === part)?.reason ?? "Nothing is published for it.";
}

function Column({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("flex min-w-0 flex-col gap-4 p-6", className)}>{children}</section>;
}

function Others(props: VitalsViewProps) {
  const { signals } = props;
  const data = signals.data;
  if (!data)
    return (
      <div className="flex flex-col">
        {signals.gathering && (
          <Notice kind="reading">
            Asking OpenSSF, deps.dev and GitHub what others say. This fills in by itself.
          </Notice>
        )}
        <Column>
          <PaneHeader
            title="What others say"
            note={
              signals.missing
                ? "This Report was written without what others say of it."
                : signals.error
                  ? `It could not be read. ${signals.error}`
                  : "The OpenSSF Scorecard, GitHub’s community standards, and who depends on it."
            }
          />
          {signals.gathering && <NotReadYet shape="strata" />}
        </Column>
      </div>
    );
  return (
    <>
      <div className="grid divide-line-default max-lg:divide-y max-sm:hidden lg:grid-cols-[460fr_369fr_369fr] lg:divide-x">
        <Scorecard {...props} data={data} />
        <Community {...props} data={data} />
        <Used {...props} data={data} />
      </div>
      <OthersOnPhone {...props} data={data} />
    </>
  );
}

function Scorecard({ data, allChecks, href }: VitalsViewProps & { data: Signals }) {
  const { now } = useReportClock();
  const card = data.scorecard;
  if (!card)
    return (
      <Column>
        <PaneHeader title="No OpenSSF Scorecard" note={whyNot(data, "scorecard")} />
      </Column>
    );
  const checks = checksOf(card);
  const shown = allChecks ? checks : checks.slice(0, CHECKS_SHOWN);
  const link = href({ view: allChecks ? undefined : "scorecard" });
  return (
    <Column>
      <PaneHeader
        title={`${card.score.toFixed(1)} of 10 on the OpenSSF Scorecard`}
        note={`Scored on ${scoredOn(card.date, now)}. ${
          shown.length < checks.length
            ? `${capital(inWords(shown.length))} of its ${checks.length} checks.`
            : `All ${checks.length} checks.`
        }`}
        {...(link && checks.length > CHECKS_SHOWN
          ? { link: { label: allChecks ? "Fewer" : `All ${checks.length}`, href: link } }
          : {})}
      />
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((c) => (
          <li key={c.name} title={c.why} className="flex h-7.5 items-center gap-3">
            <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{c.name}</span>
            <span aria-hidden className="flex gap-0.5">
              {Array.from({ length: 10 }, (_, i) => (
                <span
                  key={i}
                  className={cx(
                    "h-2 w-2.25 rounded-[1px]",
                    c.score !== null && i < c.score ? "bg-data-amount-4" : "bg-data-track",
                  )}
                />
              ))}
            </span>
            <span
              className={cx(
                "w-5 text-right type-body-14",
                c.score !== null && c.score < 6 ? "text-primary" : "text-secondary",
              )}
            >
              {c.score ?? "–"}
              <span className="sr-only"> of 10</span>
            </span>
          </li>
        ))}
      </ul>
    </Column>
  );
}

function Community({ data, licence, about }: VitalsViewProps & { data: Signals }) {
  if (!data.community)
    return (
      <Column>
        <PaneHeader title="Community standards" note={whyNot(data, "community")} />
      </Column>
    );
  const list = standardsOf(data.community.files, licence, about);
  const met = list.filter((f) => f.found).length;
  return (
    <Column>
      <PaneHeader
        title={`${met} of ${list.length} community standards`}
        note="What GitHub asks of an open project."
      />
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map((f) => (
          <li key={f.name} className="flex h-7.5 items-center gap-2.5">
            {f.found ? (
              <Check size={16} className="shrink-0 text-primary" aria-hidden />
            ) : (
              <Minus size={16} className="shrink-0 text-tertiary" aria-hidden />
            )}
            <span
              className={cx(
                "min-w-0 flex-1 truncate type-body-14",
                f.found ? "text-primary" : "text-secondary",
              )}
            >
              {f.url ? (
                <a href={f.url} className="rounded-sm text-inherit no-underline hover:underline">
                  {f.name}
                </a>
              ) : (
                f.name
              )}
              {f.found && <span className="sr-only">, there</span>}
            </span>
            {!f.found && <span className="type-small-13 text-tertiary">Not there</span>}
          </li>
        ))}
      </ul>
    </Column>
  );
}

const dependents = (signals: Signals) =>
  signals.dependents?.reduce((a, d) => a + d.total, 0) ?? null;

const since = (line: { points: { at: number }[] }) =>
  String(new Date((line.points[0]?.at ?? 0) * 1000).getUTCFullYear());

function Used({ data, responses, href }: VitalsViewProps & { data: Signals }) {
  const total = dependents(data);
  const issues = responses.data?.issues;
  const published = data.dependents !== null && data.dependents.length > 0;
  return (
    <Column className="gap-3.5">
      <PaneHeader
        title={
          published
            ? `${grouped(total ?? 0)} ${total === 1 ? "package depends" : "packages depend"} on it`
            : "Stars and forks"
        }
        note={
          published
            ? "Counted by deps.dev, for the version it installs by default."
            : data.dependents === null
              ? `Who depends on it is not known. ${whyNot(data, "dependents")}`
              : "It publishes no package that deps.dev knows."
        }
      />
      {data.stars && (
        <>
          <p className="flex items-baseline gap-2">
            <span className="type-body-14-medium text-primary">Stars</span>
            <span className="type-body-14 text-secondary">{grouped(data.stars.total)}</span>
          </p>
          {data.stars.points.length > 1 && (
            <Growth
              label={`Stars since ${since(data.stars)}`}
              from={since(data.stars)}
              values={data.stars.points.map((p) => p.count)}
            />
          )}
        </>
      )}
      <dl className="m-0 flex flex-col gap-3.5 pt-1">
        {data.forks && <Fact name="Forks" value={grouped(data.forks.total)} />}
        {issues && issues.typical_hours !== null && (
          <Fact
            name="Answered"
            value={<Answered href={href}>Half of new issues</Answered>}
            detail={answeredWords(issues.typical_hours)}
          />
        )}
      </dl>
    </Column>
  );
}

function Answered({ href, children }: { href: VitalsViewProps["href"]; children: ReactNode }) {
  const link = href({ screen: "issues" });
  if (!link) return <>{children}</>;
  return (
    <Pressable
      href={link}
      className={cx("inline-flex items-center gap-1 rounded-sm hov:underline", ringInside)}
    >
      {children}
      <ChevronRight size={16} className="text-tertiary" aria-hidden />
    </Pressable>
  );
}

function OthersOnPhone({
  data,
  responses,
  licence,
  about,
  href,
}: VitalsViewProps & { data: Signals }) {
  const { now } = useReportClock();
  const list = data.community ? standardsOf(data.community.files, licence, about) : null;
  const missing = list?.filter((f) => !f.found).map((f) => f.name.toLowerCase()) ?? [];
  const total = dependents(data);
  const issues = responses.data?.issues;
  const rows: { name: string; value: ReactNode; detail?: ReactNode }[] = [
    ...(data.scorecard
      ? [
          {
            name: "Scorecard",
            value: `${data.scorecard.score.toFixed(1)} of 10`,
            detail: `OpenSSF, on ${scoredOn(data.scorecard.date, now)}`,
          },
        ]
      : []),
    ...(list
      ? [
          {
            name: "Community",
            value: `${list.length - missing.length} of ${list.length} standards`,
            detail: missing.length ? `No ${missing.join(", ")}` : "All there",
          },
        ]
      : []),
    ...(data.dependents?.length
      ? [
          {
            name: "Used by",
            value: `${grouped(total ?? 0)} packages`,
            detail: "Counted by deps.dev",
          },
        ]
      : []),
    ...(data.stars ? [{ name: "Stars", value: grouped(data.stars.total) }] : []),
    ...(data.forks ? [{ name: "Forks", value: grouped(data.forks.total) }] : []),
    ...(issues && issues.typical_hours !== null
      ? [
          {
            name: "Answered",
            value: <Answered href={href}>Half of new issues</Answered>,
            detail: answeredWords(issues.typical_hours),
          },
        ]
      : []),
  ];
  return (
    <section className="flex flex-col gap-4 px-4 py-6 sm:hidden">
      <PaneHeader lead title="What others say" />
      <dl className="m-0 flex flex-col divide-y divide-line-subtle">
        {rows.map((r) => (
          <div key={r.name} className="py-2.5 first:pt-0">
            <Fact large name={r.name} value={r.value} detail={r.detail} />
          </div>
        ))}
      </dl>
    </section>
  );
}
