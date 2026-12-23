import type { Identity, WorkItem } from "@commitscape/data";
import { Share07 } from "@untitledui/icons";
import { Button, Fact, IconButton } from "../../ds";
import { monthShort, num } from "../../drawings/format";
import { SmallYear } from "../../drawings/SmallYear";
import { Failed, Head, Waiting } from "../parts";
import {
  dayWords,
  firstName,
  joined as list,
  SECONDS_A_DAY,
  times,
  word,
  type Loaded,
} from "../words";
import { yearsOf, type Calendar } from "./model";
import { Elsewhere, Line, Portrait, PublicOnly, RingsSummary } from "./Portrait";

export type ProfilePostsProps = {
  identity: Identity;
  calendar: Calendar;
  now: number;
  items: Loaded<WorkItem[]>;
  self: boolean;
  onShare: () => void;
  onRetry?: () => void;
};

const DAYS = 365;

const seconds = (item: WorkItem) => Date.parse(item.at) / 1000;

const changed = (i: WorkItem) => (i.additions ?? 0) + (i.deletions ?? 0);

const repositoryName = (repo: string) => repo.split("/").at(-1) ?? repo;

const owner = (repo: string) => repo.split("/")[0]?.toLowerCase() ?? "";

function findings(items: readonly WorkItem[], identity: Identity, self: boolean) {
  const me = identity.login.toLowerCase();
  const merged = items.filter((i) => i.kind === "pr" && owner(i.repo) !== me);
  const by = new Map<string, number>();
  for (const i of merged) by.set(repositoryName(i.repo), (by.get(repositoryName(i.repo)) ?? 0) + 1);
  const own = [
    ...new Set(items.filter((i) => owner(i.repo) === me).map((i) => repositoryName(i.repo))),
  ];
  const whose = self ? "yours" : `${firstName(identity.name ?? identity.login)}’s`;
  const rest = own.length === 0 ? "" : ` The rest is in ${list(own)}, ${whose} own.`;
  return {
    title:
      merged.length === 0
        ? "Nothing merged into other people’s work yet"
        : `${word(merged.length).replace(/^\w/, (c) => c.toUpperCase())} of them ${merged.length === 1 ? "was" : "were"} merged into other people’s work`,
    note:
      merged.length === 0
        ? `Everything here is in ${list(own) || "their own repositories"}.`
        : `${list([...by].map(([name, n]) => `${word(n)} in ${name}`)).replace(/^\w/, (c) => c.toUpperCase())}.${rest}`,
  };
}

function Posts({
  items,
  identity,
  now,
  phone,
}: {
  items: readonly WorkItem[];
  identity: Identity;
  now: number;
  phone: boolean;
}) {
  const today = Math.floor(now / SECONDS_A_DAY);
  const start = today - DAYS + 1;
  const joinedDay = Math.floor(Date.parse(identity.createdAt) / 1000 / SECONDS_A_DAY);
  const joinedMonth = new Date(Date.parse(identity.createdAt));
  const monthStart = Math.floor(
    Date.UTC(joinedMonth.getUTCFullYear(), joinedMonth.getUTCMonth(), 1) / 1000 / SECONDS_A_DAY,
  );
  return (
    <SmallYear
      posts={items.map((i) => ({
        id: i.url,
        day: Math.floor(seconds(i) / SECONDS_A_DAY) - start,
        repository: i.repo,
        lines: Math.max(1, changed(i)),
      }))}
      start={new Date(start * SECONDS_A_DAY * 1000).toISOString().slice(0, 10)}
      days={DAYS}
      from={joinedDay > start ? Math.max(0, monthStart - start) : 0}
      label={`${identity.name ?? identity.login}: a post for each piece of work, on its day`}
      height={phone ? 120 : 170}
      names={!phone}
      width={phone ? 358 : 834}
    />
  );
}

function shortDay(seconds: number, now: number): string {
  const date = new Date(seconds * 1000);
  const name = `${date.getUTCDate()} ${monthShort(date.getUTCMonth())}`;
  const year = date.getUTCFullYear();
  return year === new Date(now * 1000).getUTCFullYear() ? name : `${name} ${year}`;
}

function List({ items, now, phone }: { items: readonly WorkItem[]; now: number; phone: boolean }) {
  let previous = "";
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {items.map((i) => {
        const day = dayWords(seconds(i), now);
        const shown = day === previous ? "" : shortDay(seconds(i), now);
        previous = day;
        const number = i.number === null ? "" : `#${i.number}, merged`;
        const lines = i.additions === null ? "" : `+${num(i.additions)}`;
        if (phone)
          return (
            <li key={i.url} className="flex gap-3 border-t border-line-subtle py-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <a href={i.url} className="type-body-16 text-primary no-underline hover:underline">
                  {i.title}
                </a>
                <span className="type-body-14 text-tertiary">
                  {[day, i.repo, number].filter(Boolean).join(". ")}
                </span>
              </span>
              <span className="type-body-14 text-primary tabular-nums">{lines}</span>
            </li>
          );
        return (
          <li key={i.url} className="flex h-11 items-center gap-4 border-t border-line-subtle">
            <span className="min-w-13 shrink-0 type-small-13 whitespace-nowrap text-tertiary">
              {shown}
            </span>
            <a
              href={i.url}
              title={i.title}
              className="min-w-0 flex-1 truncate rounded-sm type-body-14 text-primary no-underline hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {i.title}
            </a>
            <span
              title={i.repo}
              className="w-37 shrink-0 truncate type-small-13 text-secondary max-lg:hidden"
            >
              {i.repo}
            </span>
            <span className="w-27 shrink-0 type-small-13 text-secondary">{number}</span>
            <span className="w-14 shrink-0 text-right type-body-14 text-primary tabular-nums">
              {lines}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Somebody with little in the last year: every piece of work as a post on its day, and all of them in words. */
export function ProfilePosts(props: ProfilePostsProps) {
  const { identity, calendar, now, items, self } = props;
  const rings = yearsOf(calendar);
  const total = rings.reduce((n, y) => n + y.total, 0);
  const loaded =
    typeof items === "string" ? [] : [...items].sort((a, b) => seconds(b) - seconds(a));
  const merged = loaded.filter((i) => i.kind === "pr");
  const repositories = new Set(loaded.map((i) => i.repo.toLowerCase())).size;
  const first = loaded.at(-1);
  const firstMerge = [...merged]
    .reverse()
    .find((i) => owner(i.repo) !== identity.login.toLowerCase());
  const finding = findings(loaded, identity, self);
  const who = self ? "you" : firstName(identity.name ?? identity.login);
  const title =
    typeof items === "string"
      ? "The last 12 months"
      : loaded.length === 0
        ? "Nothing public in the last 12 months"
        : `${times(loaded.length, "piece of work", "pieces of work")} so far, the first on ${dayWords(seconds(first!), now)}`;
  const newcomer = Date.parse(identity.createdAt) / 1000 > now - DAYS * SECONDS_A_DAY;
  const note = `Every piece of work is a post on its day, taller with more lines. The line begins ${
    newcomer ? `in the month ${who} joined GitHub` : "a year ago"
  }.`;
  return (
    <div className="flex flex-col lg:flex-row">
      <Portrait
        identity={identity}
        actions={
          <>
            <Elsewhere identity={identity} />
            <IconButton
              icon={Share07}
              label="Copy link"
              size="touch"
              variant="secondary"
              onClick={props.onShare}
              className="sm:hidden"
            />
          </>
        }
      >
        <Line />
        <RingsSummary years={rings} contributions={total} joined={identity.createdAt} />
        <Line />
        <dl className="m-0 flex flex-col gap-3.5 max-sm:hidden">
          <Fact
            name="Commits"
            value={num(loaded.length)}
            detail={`in ${times(repositories, "repository", "repositories")}`}
          />
          {merged.length > 0 && (
            <Fact name="Merged" value={num(merged.length)} detail="pull requests" />
          )}
          {firstMerge && (
            <Fact
              name="First merge"
              value={dayWords(seconds(firstMerge), now)}
              detail={`in ${firstMerge.repo}`}
            />
          )}
        </dl>
        <Line />
        <div className="max-sm:hidden">
          <PublicOnly />
        </div>
      </Portrait>
      <div className="flex min-w-0 flex-1 flex-col max-sm:mt-4 max-sm:border-t max-sm:border-line-default">
        <div className="flex flex-col gap-4 px-6 py-7 max-sm:px-4 max-sm:py-4">
          <Head level="page" title={title} note={note} />
          {items === "loading" ? (
            <Waiting height={196} label="Reading the work" />
          ) : items === "failed" ? (
            <Failed words="The work could not be read." onRetry={props.onRetry} height={196} />
          ) : (
            loaded.length > 0 && (
              <>
                <div className="max-sm:hidden">
                  <Posts items={loaded} identity={identity} now={now} phone={false} />
                </div>
                <div className="sm:hidden">
                  <Posts items={loaded} identity={identity} now={now} phone />
                </div>
              </>
            )
          )}
        </div>
        {loaded.length > 0 && (
          <div className="flex flex-col gap-4 border-t border-line-default p-6 pb-3 max-sm:p-4">
            <Head title={finding.title} note={finding.note} />
            <div className="max-sm:hidden">
              <List items={loaded} now={now} phone={false} />
            </div>
            <div className="sm:hidden">
              <List items={loaded} now={now} phone />
            </div>
          </div>
        )}
        <div className="border-t border-line-default p-4 sm:hidden">
          <PublicOnly />
        </div>
      </div>
    </div>
  );
}
