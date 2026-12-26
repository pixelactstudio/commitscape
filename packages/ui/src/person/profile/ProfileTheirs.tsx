import {
  PERSON_DAYS,
  type ArchetypeCheck,
  type Identity,
  type PersonDays,
  type Profile,
  type Together,
} from "@commitscape/data";
import { Scales01, Share07 } from "@untitledui/icons";
import { useMemo } from "react";
import { A, Button, IconButton } from "../../ds";
import { num } from "../../drawings/format";
import { YearIslands } from "../../lands/YearIslands";
import { Failed, Head, More, Waiting } from "../parts";
import { dayWords, firstName, ready, times, type Loaded } from "../words";
import {
  privateWork,
  pullHref,
  repositoriesOf,
  yearsOf,
  type Calendar,
  type MergedRead,
  type Twelve,
} from "./model";
import { Elsewhere, Line, Portrait, PublicOnly, RingsSummary, TwelveFacts } from "./Portrait";
import { LanguagesPane } from "./panes";
import { Repositories } from "./Repositories";

export type ProfileTheirsProps = {
  identity: Identity;
  calendar: Calendar;
  years: Profile["years"];
  now: number;
  twelve: Twelve;
  checks: Loaded<ArchetypeCheck[]>;
  /** Null where a Copy was made without them: the islands and the repositories are left out. */
  days: Loaded<PersonDays> | null;
  /** The signed-in person's login, or null for a visitor. */
  viewer: string | null;
  together: Loaded<Together> | null;
  mergedLast: Loaded<MergedRead> | null;
  built: (owner: string, name: string) => boolean;
  /** Years GitHub did not answer for. */
  missing?: readonly number[];
  onShare: () => void;
  /** Said under their name in place of the line every profile carries. */
  footnote?: string;
  onRetry?: () => void;
};

function Islands({
  days,
  login,
  first,
  phone,
  onRetry,
}: {
  days: Loaded<PersonDays>;
  login: string;
  first: string;
  phone: boolean;
  onRetry?: () => void;
}) {
  const height = phone ? 330 : 556;
  const note = phone
    ? "An island is a repository, a column is a day there. Touch one to go there."
    : "An island is a repository, a hill is a month, a column is a day there, as tall as what was done that day. Click one to go there.";
  const repositories = useMemo(
    () =>
      ready(days)
        ? days.repositories.map((r) => ({
            owner: r.owner,
            name: r.name,
            made: r.made,
            reviewed: r.reviewed,
          }))
        : [],
    [days],
  );
  if (!ready(days))
    return (
      <div className="flex flex-col gap-1">
        <Head level={phone ? "lead" : "page"} title="Where they work" note={note} />
        {days === "loading" ? (
          <Waiting height={height} label="Reading where they work" />
        ) : (
          <Failed words="Their days could not be read." onRetry={onRetry} height={height} />
        )}
      </div>
    );
  const repos = repositoriesOf(days);
  const top = repos[0];
  const title = !top
    ? "Nothing public in the last 12 months"
    : phone
      ? `Most of the last 12 months went into ${top.name}`
      : `${first} worked in ${top.name} on ${num(top.days.filter((v) => v > 0).length)} of ${num(PERSON_DAYS)} days`;
  return (
    <div className="flex flex-col gap-1">
      <Head level={phone ? "lead" : "page"} title={title} note={note} />
      {repos.length > 0 && (
        <YearIslands
          id={`year ${login}`}
          repositories={repositories}
          end={days.firstDay + days.made.length - 1}
          label={`Where ${first} worked in 12 months`}
          height={height}
          className="-mx-6 mt-2 max-sm:-mx-4"
        />
      )}
    </div>
  );
}

type BetweenRow = { label: string; short?: string; note?: string; a: number; b: number };

const share = (value: number, row: BetweenRow) => `${(value / Math.max(1, row.a, row.b)) * 100}%`;

function Pair({ row }: { row: BetweenRow }) {
  return (
    <span aria-hidden className="flex w-75.75 shrink-0 gap-0.75 max-xl:w-40">
      <span className="flex h-2 flex-1 justify-end">
        <span style={{ width: share(row.a, row) }} className="h-2 rounded-xs bg-data-you" />
      </span>
      <span className="flex h-2 flex-1">
        <span style={{ width: share(row.b, row) }} className="h-2 rounded-xs bg-data-amount-4" />
      </span>
    </span>
  );
}

const betweenRows = (together: Together): BetweenRow[] => [
  ...(together.reviews.a.pulls + together.reviews.b.pulls > 0
    ? [
        {
          label: "Reviews for each other",
          a: together.reviews.a.pulls,
          b: together.reviews.b.pulls,
        },
      ]
    : []),
  ...(together.files && together.files.both > 0
    ? [
        {
          label: `Files changed in ${together.files.name}`,
          short: `Files in ${together.files.name}, ${num(together.files.both)} by both`,
          note: `${num(together.files.both)} by both`,
          a: together.files.a,
          b: together.files.b,
        },
      ]
    : []),
  ...together.repositories.slice(0, 4).map((r) => ({
    label: `Commits in ${r.owner}/${r.name}`,
    short: `Commits in ${r.name}`,
    a: r.a,
    b: r.b,
  })),
];

export const hasBetween = (together: Loaded<Together> | null): boolean =>
  together !== null &&
  (together === "loading" || together === "failed" || betweenRows(together).length > 0);

function Between({
  together,
  first,
  login,
  viewer,
  phone,
  onRetry,
}: {
  together: Loaded<Together>;
  first: string;
  login: string;
  viewer: string;
  phone: boolean;
  onRetry?: () => void;
}) {
  if (!ready(together))
    return (
      <div className="flex flex-col gap-4">
        <Head title={`You and ${first}`} />
        {together === "loading" ? (
          <Waiting height={200} label="Reading what is between you" />
        ) : (
          <Failed words="What is between you could not be read." onRetry={onRetry} height={200} />
        )}
      </div>
    );
  const rows = betweenRows(together);
  const reviews = together.reviews.a.pulls + together.reviews.b.pulls;
  const title =
    reviews > 0
      ? phone
        ? `You reviewed each other ${times(reviews, "time")}`
        : `You and ${first} have reviewed each other ${times(reviews, "time")}`
      : `You and ${first} both work in ${times(together.repositories.length, "repository", "repositories")}`;
  const versus = `/vs/${viewer}/${login}`;
  return (
    <div className="flex flex-col gap-4">
      <Head
        title={title}
        note={`Yours in blue, ${first}’s beside it, in 12 months.`}
        aside={phone ? undefined : <More href={versus}>Open Versus</More>}
      />
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) =>
          phone ? (
            <li key={r.label} className="flex flex-col gap-1.5 border-t border-line-subtle py-2.5">
              <span className="flex items-center gap-2 type-body-16">
                <span className="w-10 text-data-you tabular-nums">{num(r.a)}</span>
                <span className="min-w-0 flex-1 truncate text-center text-primary">
                  {r.short ?? r.label}
                </span>
                <span className="w-10 text-right text-primary tabular-nums">{num(r.b)}</span>
              </span>
              <span aria-hidden className="flex gap-1">
                <span className="flex h-2 flex-1 justify-end">
                  <span style={{ width: share(r.a, r) }} className="h-2 rounded-xs bg-data-you" />
                </span>
                <span className="flex h-2 flex-1">
                  <span
                    style={{ width: share(r.b, r) }}
                    className="h-2 rounded-xs bg-data-amount-4"
                  />
                </span>
              </span>
            </li>
          ) : (
            <li
              key={r.label}
              className="flex h-10 items-center gap-3.5 border-t border-line-subtle"
            >
              <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                {r.label}
                {r.note && <span className="text-tertiary">{`, ${r.note}`}</span>}
              </span>
              <span className="w-9 shrink-0 text-right type-body-14 text-data-you tabular-nums">
                {num(r.a)}
              </span>
              <Pair row={r} />
              <span className="w-9 shrink-0 type-body-14 text-primary tabular-nums">
                {num(r.b)}
              </span>
            </li>
          ),
        )}
      </ul>
      {phone && <More href={versus}>Open Versus</More>}
    </div>
  );
}

function MergedLast({
  merged,
  login,
  now,
  all,
  onRetry,
}: {
  merged: Loaded<MergedRead>;
  login: string;
  now: number;
  all: number | null;
  onRetry?: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5 border-line-default p-6 max-xl:border-t xl:border-l">
      <h2 className="type-heading-16 text-primary">Merged last</h2>
      {merged === "loading" ? (
        <Waiting height={240} label="Reading what was merged last from GitHub" />
      ) : merged === "failed" ? (
        <Failed
          words="Their merged pull requests could not be read."
          onRetry={onRetry}
          height={240}
        />
      ) : merged.items.length === 0 ? (
        <p className="type-body-14 text-secondary">Nothing merged in a public repository yet.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
          {merged.items.map((i) => (
            <li key={`${i.repo}#${i.number}`} className="flex min-w-0 flex-col">
              <A
                href={pullHref(i)}
                {...(i.ours ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                className="truncate rounded-sm type-body-14 text-primary no-underline hover:underline focus-visible:outline-2 focus-visible:outline-primary"
              >
                {i.title}
              </A>
              <span className="truncate type-small-13 text-tertiary">
                {`${i.repo} #${i.number}, ${dayWords(Date.parse(i.at) / 1000, now)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <More href={`/u/${login}/work`}>{all === null ? "All of it" : `All ${num(all)}`}</More>
    </div>
  );
}

/** Somebody else: who they are, where the last year went as islands, and what is between the two of you. */
export function ProfileTheirs(props: ProfileTheirsProps) {
  const { identity, calendar, years, now, twelve, checks, days, viewer, together, mergedLast } =
    props;
  const name = identity.name ?? identity.login;
  const first = firstName(name);
  const rings = yearsOf(calendar);
  const total = rings.reduce((n, y) => n + y.total, 0);
  const inPrivate = days !== null && ready(days) ? privateWork(days).total : 0;
  const between = viewer !== null && hasBetween(together) ? together : null;
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <div className="flex flex-col lg:flex-row">
        <Portrait
          identity={identity}
          actions={
            <>
              {viewer && (
                <>
                  <Button
                    size="sm"
                    icon={Scales01}
                    href={`/vs/${viewer}/${identity.login}`}
                    className="max-sm:hidden lg:min-w-0 lg:grow lg:basis-40"
                  >
                    Compare with you
                  </Button>
                  <Button
                    size="lg"
                    icon={Scales01}
                    href={`/vs/${viewer}/${identity.login}`}
                    className="flex-1 sm:hidden"
                  >
                    Compare with you
                  </Button>
                </>
              )}
              <IconButton
                icon={Share07}
                label="Copy link"
                size="touch"
                variant="secondary"
                onClick={props.onShare}
                className="sm:hidden"
              />
              <Elsewhere identity={identity} />
            </>
          }
        >
          <Line />
          <div className="max-sm:hidden">
            <RingsSummary
              years={rings}
              contributions={total}
              joined={identity.createdAt}
              missing={props.missing}
            />
          </div>
          <div className="sm:hidden">
            <RingsSummary
              years={rings}
              contributions={total}
              joined={identity.createdAt}
              missing={props.missing}
              phone
            />
          </div>
          <Line />
          <div className="max-sm:hidden">
            <TwelveFacts twelve={twelve} checks={checks} inPrivate={inPrivate} />
          </div>
          <Line />
          <div className="max-sm:hidden">
            <PublicOnly words={props.footnote} />
          </div>
        </Portrait>
        <div className="flex min-w-0 flex-1 flex-col divide-y divide-line-default">
          {days !== null && (
            <div className="px-6 pt-7 max-sm:mt-4 max-sm:border-t max-sm:border-line-default max-sm:px-4 max-sm:pt-4">
              <div className="max-sm:hidden">
                <Islands
                  days={days}
                  login={identity.login}
                  first={first}
                  phone={false}
                  onRetry={props.onRetry}
                />
              </div>
              <div className="sm:hidden">
                <Islands
                  days={days}
                  login={identity.login}
                  first={first}
                  phone
                  onRetry={props.onRetry}
                />
              </div>
            </div>
          )}
          <div className="p-6 max-sm:p-4 sm:border-b-0">
            {between && viewer ? (
              <>
                <div className="max-sm:hidden">
                  <Between
                    together={between}
                    first={first}
                    login={identity.login}
                    viewer={viewer}
                    phone={false}
                    onRetry={props.onRetry}
                  />
                </div>
                <div className="sm:hidden">
                  <Between
                    together={between}
                    first={first}
                    login={identity.login}
                    viewer={viewer}
                    phone
                    onRetry={props.onRetry}
                  />
                </div>
              </>
            ) : (
              <LanguagesPane years={years} />
            )}
          </div>
          <div className="flex flex-col gap-4 p-4 sm:hidden">
            <h2 className="type-heading-20 text-primary">12 months</h2>
            <TwelveFacts twelve={twelve} checks={checks} inPrivate={inPrivate} phone />
          </div>
          <div className="p-4 sm:hidden">
            <PublicOnly words={props.footnote} />
          </div>
        </div>
      </div>
      {days !== null && (
        <div
          className={
            mergedLast && viewer
              ? "grid grid-cols-1 max-sm:hidden xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
              : "flex flex-col max-sm:hidden"
          }
        >
          <div className="min-w-0 p-6 pb-3">
            <Repositories
              id="standings"
              days={days}
              self={false}
              first={first}
              login={identity.login}
              built={props.built}
              onRetry={props.onRetry}
            />
          </div>
          {mergedLast && viewer && (
            <MergedLast
              merged={mergedLast}
              login={identity.login}
              now={now}
              all={twelve.merged}
              onRetry={props.onRetry}
            />
          )}
        </div>
      )}
    </div>
  );
}
