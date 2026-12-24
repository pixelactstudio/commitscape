import { useContext, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowUpRight, CheckCircle } from "@untitledui/icons";
import type { IssueAsk, IssueDetail, IssueRow, IssueStats } from "@commitscape/data";
import { Stems, type StemMark } from "../drawings";
import {
  Avatar,
  Button,
  Choice,
  cx,
  Filter,
  Label,
  PageFailed,
  PaneHeader,
  Path,
  ringInside,
  SearchField,
  SkeletonRow,
} from "../ds";
import { useReportClock } from "../ds/now";
import { Stretch } from "../ds/Stretch";
import { date, grouped, many, within } from "../format";
import { pullWindowOf } from "../git/ask";
import { gitKey, useGit, type GitSource } from "../git/source";
import { LoginsContext } from "../reader";
import type { Route } from "../route";
import { commit, file, issue, person, pull, pullsBy, release, routeTo, type Target } from "../to";
import { NEW_TAB } from "../pulls/links";
import type { ScreenProps } from "./props";

const STATES = ["open", "closed", "all"] as const;
type Shown = (typeof STATES)[number];
const shownOf = (state: string | undefined): Shown =>
  (STATES as readonly string[]).includes(state ?? "") ? (state as Shown) : "all";

const DAY = 86_400;
const FILES_SHOWN = 12;

/** The issues the address asks for: the Window, the state, an author, words or a number, and the page. */
export function issueAskOf(
  route: Pick<Route, "window" | "from" | "to" | "state" | "q" | "author" | "page">,
  reported?: string,
): IssueAsk {
  const state = shownOf(route.state);
  return {
    ...pullWindowOf(route, reported),
    ...(state === "all" ? {} : { state }),
    ...(route.q ? { q: route.q } : {}),
    ...(route.author ? { author: route.author } : {}),
    ...(route.page && route.page > 1 ? { page: route.page } : {}),
  };
}

const issuesQuery = (git: GitSource, ask: IssueAsk) => ({
  queryKey: gitKey(git, "issues", JSON.stringify(ask)),
  queryFn: () => (git.issues ? git.issues(ask) : Promise.reject(new Error("No issues here."))),
  staleTime: 60_000,
  placeholderData: keepPreviousData,
  retry: 1,
});

function useHref(route: Route) {
  const git = useGit();
  const logins = useContext(LoginsContext);
  const to = (target: Target) => git.href(routeTo(route, target));
  const byLogin = (login: string) => {
    for (const [id, l] of logins)
      if (l.toLowerCase() === login.toLowerCase()) return to(person(id));
    return undefined;
  };
  return { to, byLogin };
}

function A({
  href,
  title,
  className,
  children,
}: {
  href?: string | undefined;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return href ? (
    <a
      href={href}
      title={title}
      className={cx("no-underline hov:underline", ringInside, className)}
    >
      {children}
    </a>
  ) : (
    <span title={title} className={className}>
      {children}
    </span>
  );
}

/** The repository's issues: opened and closed over the Window with the backlog, who opens and closes them, then the list; or one issue, when the address names it. */
export function IssuesScreen({ meta, route, go }: ScreenProps) {
  const git = useGit();
  if (!git.issues || !git.issueStats || !git.issue)
    return (
      <p className="px-6 py-10 type-body-14 text-secondary">Issues are not kept for this Report.</p>
    );
  return route.issue !== undefined ? (
    <IssuePage number={route.issue} route={route} />
  ) : (
    <IssueList meta={meta} route={route} go={go} />
  );
}

function IssueList({ meta, route, go }: Pick<ScreenProps, "meta" | "route" | "go">) {
  const git = useGit();
  const window = pullWindowOf(route, meta.window);
  const span = within(
    route.from !== undefined || route.to !== undefined ? "range" : (window.window ?? "all"),
  );
  const stats = useQuery({
    queryKey: gitKey(git, "issue-stats", JSON.stringify(window)),
    queryFn: () => (git.issueStats as NonNullable<GitSource["issueStats"]>)(window),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });
  const s = stats.data;
  if (stats.isError && !s)
    return (
      <PageFailed words="The issues could not be read." onRetry={() => void stats.refetch()} />
    );
  if (!s) return <IssuesSkeleton />;
  if (!s.read && s.total === 0)
    return (
      <div className="flex flex-col gap-1 p-14 max-sm:px-4 max-sm:py-6">
        <h2 className="type-title-28 text-primary">No issues read yet</h2>
        <p className="type-body-14 text-secondary">
          Issues are read from GitHub with the pull requests, after a Build.
        </p>
      </div>
    );
  return (
    <div className="flex flex-col divide-y divide-line-default sm:min-h-[calc(100dvh-4.25rem)]">
      <Trend s={s} span={span} />
      <People s={s} span={span} route={route} />
      <IssueTable route={route} go={go} meta={meta} />
    </div>
  );
}

function marksOf(t: NonNullable<IssueStats["trend"]>, values: number[]): StemMark[] {
  const from = new Date(t.from * 1000);
  const startOf = (i: number) =>
    new Date(
      t.unit === "week"
        ? (t.from + i * 7 * DAY) * 1000
        : Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1),
    );
  const years = startOf(values.length - 1).getUTCFullYear() !== from.getUTCFullYear();
  return values.map((value, i) => {
    const d = startOf(i);
    const month = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const inYear = `${month} ${d.getUTCFullYear()}`;
    const week = t.unit === "week";
    return {
      label: week ? `${d.getUTCDate()} ${month}` : years ? inYear : month,
      name: week ? `Week of ${d.getUTCDate()} ${inYear}` : inYear,
      value,
      words: grouped(value),
    };
  });
}

function Trend({ s, span }: { s: IssueStats; span: string }) {
  const t = s.trend;
  const title = `${grouped(s.opened)} opened and ${grouped(s.closed)} closed ${span}`;
  if (!t)
    return (
      <section className="flex flex-col gap-1 px-6 py-7 max-sm:px-4">
        <h2 className="type-title-28 text-balance text-primary">{title}</h2>
        <p className="type-body-14 text-secondary">{grouped(s.open)} open now.</p>
      </section>
    );
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <section className="flex flex-col gap-5 px-6 pt-7 pb-6 max-sm:px-4">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">{title}</h2>
          <p className="type-body-14 text-secondary">
            {grouped(s.open)} open now. A stem is how many were open at the end of each {t.unit}.
          </p>
        </div>
        <Stems
          label={`Issues open at the end of each ${t.unit}`}
          marks={marksOf(
            t,
            t.open.map((v) => Math.max(0, v)),
          )}
        />
      </section>
      <div className="flex flex-col divide-y divide-line-default lg:flex-row lg:divide-x lg:divide-y-0 lg:*:flex-1">
        {(
          [
            ["Opened", t.opened],
            ["Closed", t.closed],
          ] as const
        ).map(([name, values]) => (
          <section key={name} className="flex min-w-0 flex-col gap-5 p-6 max-sm:px-4">
            <PaneHeader title={name} note={`Issues ${name.toLowerCase()} each ${t.unit}.`} />
            <Stems
              label={`Issues ${name.toLowerCase()} each ${t.unit}`}
              marks={marksOf(t, values)}
              width={560}
            />
          </section>
        ))}
      </div>
    </div>
  );
}

function People({ s, span, route }: { s: IssueStats; span: string; route: Route }) {
  const href = useHref(route);
  return (
    <section className="flex flex-col gap-3 px-6 pt-6 pb-4 max-sm:px-4">
      <PaneHeader
        title="Who opens and closes them"
        note={`Issues each person opened ${span}, and those their merged pull requests closed.`}
      />
      {s.people.length === 0 ? (
        <p className="type-body-14 text-secondary">
          Nobody opened or closed an issue in this time.
        </p>
      ) : (
        <ul
          aria-label="People and their issues"
          className="flex flex-col divide-y divide-line-subtle"
        >
          {s.people.map((p) => (
            <li
              key={p.login}
              className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-1.5"
            >
              <Avatar login={p.login} name={p.login} size={20} />
              <A
                href={href.byLogin(p.login)}
                className="min-w-0 flex-1 truncate type-body-14 text-primary max-sm:basis-[calc(100%-2.25rem)]"
              >
                {p.login}
              </A>
              <A
                href={href.to({ screen: "issues", author: p.login })}
                className="type-small-13 text-secondary max-sm:ml-9"
              >
                {many(p.opened, "issue opened", "issues opened")}
              </A>
              <A
                href={href.to(pullsBy(p.login))}
                className="w-36 text-right type-small-13 text-secondary max-sm:w-auto"
              >
                {grouped(p.closedByPulls)} closed by their pulls
              </A>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IssueTable({ route, go, meta }: Pick<ScreenProps, "route" | "go" | "meta">) {
  const git = useGit();
  const ask = issueAskOf(route, meta.window);
  const list = useQuery(issuesQuery(git, ask));
  const href = useHref(route);
  const l = list.data;
  const state = shownOf(route.state);
  return (
    <section className="flex flex-col" aria-labelledby="issues-list">
      <div className="flex flex-col gap-1 px-6 pt-6 pb-3 max-sm:px-4">
        <h2 id="issues-list" className="type-heading-16 text-primary">
          Issues {l && <span className="type-body-14 text-secondary">{grouped(l.total)}</span>}
        </h2>
        {l && (
          <p className="type-small-13 text-secondary">
            {grouped(l.counts.open)} open, {grouped(l.counts.closed)} closed
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-6 py-2.5 max-sm:px-4">
        <SearchField
          value={route.q ?? ""}
          label="Find issues"
          placeholder="Words or #number"
          onChange={(q) => go({ q: q || undefined, page: undefined }, true)}
          className="min-w-56 flex-1 max-sm:h-11"
        />
        <Choice
          label="State"
          value={state}
          onChange={(v) => go({ state: v === "all" ? undefined : v, page: undefined }, true)}
          options={[
            { value: "all", label: "All" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ]}
          className="max-sm:[&_button]:h-11"
        />
        {route.author && (
          <Filter
            name="Opened by"
            value={route.author}
            onClear={() => go({ author: undefined, page: undefined }, true)}
            onClick={() => go({ author: undefined, page: undefined }, true)}
            className="max-sm:h-11"
          />
        )}
      </div>
      {!l ? (
        <div aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      ) : l.rows.length === 0 ? (
        <p className="px-6 py-8 type-body-14 text-secondary max-sm:px-4">
          {route.q || route.author || state !== "all" ? "No issue matches." : "No issues here."}
        </p>
      ) : (
        <ul aria-label="Issues" className="border-t border-line-subtle">
          {l.rows.map((i) => (
            <IssueLine key={i.number} i={i} href={href} />
          ))}
        </ul>
      )}
      {l && l.pages > 1 && (
        <div className="flex min-h-13 items-center gap-3 px-6 max-sm:px-4">
          <span className="flex-1 type-small-13 text-tertiary">
            Page {l.page} of {l.pages}
          </span>
          <Button
            disabled={l.page <= 1}
            onClick={() => go({ page: l.page - 1 })}
            className="max-sm:h-11"
          >
            Newer
          </Button>
          <Button
            disabled={l.page >= l.pages}
            onClick={() => go({ page: l.page + 1 })}
            className="max-sm:h-11"
          >
            Older
          </Button>
        </div>
      )}
    </section>
  );
}

function IssueMark({ state }: { state: string }) {
  const Mark = state === "open" ? AlertCircle : CheckCircle;
  return (
    <span className="inline-flex shrink-0" title={state === "open" ? "Open" : "Closed"}>
      <Mark size={16} className="text-secondary" aria-hidden />
      <span className="sr-only">{state === "open" ? "Open" : "Closed"}</span>
    </span>
  );
}

function IssueLine({ i, href }: { i: IssueRow; href: ReturnType<typeof useHref> }) {
  const { offset } = useReportClock();
  return (
    <li className="relative flex min-h-11.5 items-center gap-3 border-b border-line-subtle pr-6 pl-5 hov:bg-surface-hover max-sm:min-h-14 max-sm:items-start max-sm:px-4 max-sm:py-2">
      <IssueMark state={i.state} />
      <span className="w-14 shrink-0 type-small-13 whitespace-nowrap text-tertiary">
        #{i.number}
      </span>
      <Stretch
        href={href.to(issue(i.number))}
        title={i.title}
        className="min-w-0 flex-1 truncate type-body-14 text-primary max-sm:line-clamp-2 max-sm:whitespace-normal"
      >
        {i.title}
      </Stretch>
      {i.closedBy.length > 0 && (
        <span className="relative z-1 flex shrink-0 gap-1 type-small-13 text-tertiary max-md:hidden">
          closed by
          {i.closedBy.map((n) => (
            <A key={n} href={href.to(pull(n))} className="text-secondary">
              #{n}
            </A>
          ))}
        </span>
      )}
      <span className="flex shrink-0 items-center max-sm:hidden" title={i.author ?? "someone"}>
        <Avatar login={i.author} name={i.author ?? "someone"} size={20} />
        <span className="sr-only">by {i.author ?? "someone"}</span>
      </span>
      <span className="w-24 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary">
        {date(i.createdAt, offset)}
      </span>
    </li>
  );
}

function IssuePage({ number, route }: { number: number; route: Route }) {
  const git = useGit();
  const issueQuery = useQuery({
    queryKey: gitKey(git, "issue", number),
    queryFn: () => (git.issue as NonNullable<GitSource["issue"]>)(number),
    staleTime: 60_000,
    retry: false,
  });
  if (issueQuery.isError)
    return (
      <div className="flex flex-col items-start gap-4 p-14 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-primary">No issue #{number} was read</h2>
          <p className="type-body-14 text-secondary">
            It may be a pull request, or newer than the last read.
          </p>
        </div>
        <Button href={`${git.github}/issues/${number}`} {...NEW_TAB}>
          #{number} on GitHub
        </Button>
      </div>
    );
  const d = issueQuery.data;
  if (!d)
    return (
      <div aria-busy="true" aria-label="Loading">
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
        <SkeletonRow shape="two" />
      </div>
    );
  return <Issue d={d} route={route} />;
}

function Issue({ d, route }: { d: IssueDetail; route: Route }) {
  const href = useHref(route);
  const { offset } = useReportClock();
  return (
    <section
      aria-label={`Issue ${d.number}`}
      className="flex flex-col divide-y divide-line-default sm:min-h-[calc(100dvh-4.25rem)]"
    >
      <div className="flex flex-wrap items-start gap-x-16 gap-y-4 px-6 py-7 max-sm:px-4">
        <div className="flex min-w-0 flex-1 basis-120 flex-col gap-3">
          <h2 className="type-title-28 text-balance break-words text-primary">
            <span className="text-tertiary">#{d.number}</span> {d.title}
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 type-body-14 text-secondary">
            <Avatar login={d.author} name={d.author ?? "Someone"} size={20} />
            <A href={d.author ? href.byLogin(d.author) : undefined} className="text-primary">
              {d.author ?? "Someone"}
            </A>
            <span>
              opened it {date(d.createdAt, offset)}
              {d.closedAt !== null && `, closed ${date(d.closedAt, offset)}`}
              {d.comments !== null && `, ${many(d.comments, "comment", "comments")}`}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1 type-small-13 text-secondary">
              <IssueMark state={d.state} />
              {d.state === "open" ? "Open" : d.reason === "not_planned" ? "Not planned" : "Closed"}
            </span>
            {d.labels.map((l) => (
              <Label key={l.name} name={l.name} />
            ))}
          </div>
        </div>
        <Button href={d.url} trailing={ArrowUpRight} {...NEW_TAB} className="max-sm:h-11">
          On GitHub
        </Button>
      </div>
      <div className="flex flex-col divide-y divide-line-default lg:flex-row lg:divide-x lg:divide-y-0 lg:*:flex-1">
        <section className="flex min-w-0 flex-col gap-3 p-6 max-sm:px-4">
          <PaneHeader
            title="Closed by"
            note="Pull requests that say they close it, from their description or a closing keyword."
          />
          {d.pulls.length === 0 ? (
            <p className="type-body-14 text-secondary">
              No pull request says it closes this issue.
            </p>
          ) : (
            <ul
              aria-label="Pull requests that close it"
              className="flex flex-col divide-y divide-line-subtle"
            >
              {d.pulls.map((p) => (
                <li key={p.number} className="flex min-h-11 items-center gap-3 py-1.5">
                  <span className="w-14 shrink-0 type-small-13 text-tertiary">#{p.number}</span>
                  <A
                    href={href.to(pull(p.number))}
                    className="min-w-0 flex-1 truncate type-body-14 text-primary"
                  >
                    {p.title}
                  </A>
                  <span className="type-small-13 text-tertiary">{p.state}</span>
                  {p.mergeCommit && (
                    <A
                      href={href.to(commit(p.mergeCommit))}
                      className="type-code-12 text-secondary"
                    >
                      {p.mergeCommit.slice(0, 7)}
                    </A>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex min-w-0 flex-col gap-3 p-6 max-sm:px-4">
          <PaneHeader
            title="What shipped it"
            note={
              d.commit
                ? `${many(d.commit.filesTotal, "file", "files")} changed by ${d.commit.sha.slice(0, 7)}${d.commit.released ? "" : ", in no release yet"}.`
                : "The merge commit of the first merged pull request, when the Report has it."
            }
          >
            {d.commit?.released && (
              <A
                href={href.to(release(d.commit.released))}
                className="shrink-0 type-body-14-medium text-primary"
              >
                Released in {d.commit.released}
              </A>
            )}
          </PaneHeader>
          {d.commit && (
            <ul aria-label="Files it changed" className="flex flex-col divide-y divide-line-subtle">
              {d.commit.files.slice(0, FILES_SHOWN).map((f) => (
                <li key={f.path} className="flex min-h-9 items-center gap-3">
                  <A href={href.to(file(f.path))} className="min-w-0 flex-1">
                    <Path path={f.path} />
                  </A>
                  <span className="type-small-13 text-tertiary">{f.change}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}

/** The Issues screen while it loads. */
export function IssuesSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex flex-col divide-y divide-line-default"
    >
      <div className="px-6 py-7 max-sm:px-4">
        <SkeletonRow shape="chart" />
      </div>
      <div>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}
