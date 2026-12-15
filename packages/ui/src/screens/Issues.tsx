import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CircleCheck, CircleDot } from "lucide-react";
import type { IssueAsk, IssueDetail, IssueRow, IssueStats } from "@commitscape/data";
import { date, grouped, many, WINDOW_WORDS } from "../format";
import { pullWindowOf } from "../git/ask";
import { gitKey, useGit, type GitSource } from "../git/source";
import { EntityLink, PersonLink } from "../kit/link";
import { Badge, FileCell, Legend } from "../sheet/atoms";
import { TimeColumns } from "../sheet/chart";
import { Button, Segmented } from "../sheet/controls";
import { FilterField } from "../sheet/filters";
import { Col, Columns, Rows, SecHead, Section } from "../sheet/layout";
import { SectionState, Skel, SkelRows } from "../sheet/states";
import { GitHubMark } from "../sheet/icons";
import * as to from "../to";
import type { Route } from "../route";
import type { ScreenProps } from "./props";

const STATES = ["open", "closed", "all"] as const;
type Shown = (typeof STATES)[number];
const shownOf = (state: string | undefined): Shown =>
  (STATES as readonly string[]).includes(state ?? "") ? (state as Shown) : "all";

const DAY = 86_400;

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

/** The repository's issues: opened and closed over the Window with the backlog, who opens and closes them, then the list; or one issue, when the address names it. */
export function IssuesScreen({ meta, route, go }: ScreenProps) {
  const git = useGit();
  if (!git.issues || !git.issueStats || !git.issue)
    return (
      <Section last>
        <SectionState title="Issues are not kept for this Report" minHeight={320} />
      </Section>
    );
  return route.issue !== undefined ? (
    <IssuePage number={route.issue} />
  ) : (
    <IssueList meta={meta} route={route} go={go} />
  );
}

function IssueList({ meta, route, go }: Pick<ScreenProps, "meta" | "route" | "go">) {
  const git = useGit();
  const window = pullWindowOf(route, meta.window);
  const span =
    route.from !== undefined || route.to !== undefined
      ? "the dates chosen"
      : (WINDOW_WORDS[window.window ?? "all"] ?? "all time");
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
      <Section last>
        <SectionState
          kind="error"
          title="The issues could not be read"
          text={stats.error instanceof Error ? stats.error.message : undefined}
          action={{ label: "Try again", onClick: () => void stats.refetch() }}
          minHeight={320}
        />
      </Section>
    );
  if (!s) return <IssuesSkeleton />;
  if (!s.read && s.total === 0)
    return (
      <Section last>
        <SectionState
          icon={CircleDot}
          title="No issues read yet"
          text="Issues are read from GitHub with the pull requests, after a Build."
          minHeight={320}
        />
      </Section>
    );
  return (
    <div className="flex w-full flex-col">
      <Section label="Opened and closed">
        <Trend s={s} span={span} />
      </Section>
      <Section label="People">
        <People s={s} span={span} />
      </Section>
      <Section label="Issues" last>
        <Col>
          <IssueTable route={route} go={go} meta={meta} />
        </Col>
      </Section>
    </div>
  );
}

function Trend({ s, span }: { s: IssueStats; span: string }) {
  const t = s.trend;
  const head = (
    <SecHead
      title="Opened and closed"
      sub={`${grouped(s.opened)} opened and ${grouped(s.closed)} closed in ${span}; ${grouped(s.open)} open now.`}
    />
  );
  if (!t)
    return (
      <Col>
        {head}
        <SectionState title="No issue opened or closed in this Window" minHeight={198} />
      </Col>
    );
  const step = t.unit === "week" ? 7 * DAY : 31 * DAY;
  const ats = t.opened.map((_, i) =>
    t.unit === "week"
      ? t.from + i * step
      : Date.UTC(
          new Date(t.from * 1000).getUTCFullYear(),
          new Date(t.from * 1000).getUTCMonth() + i,
          1,
        ) / 1000,
  );
  const end = (ats.at(-1) ?? t.from) + step;
  return (
    <Col>
      {head}
      <TimeColumns
        bars={ats.map((at, i) => ({
          at,
          value: (t.opened[i] ?? 0) + (t.closed[i] ?? 0),
          parts: [
            { value: t.opened[i] ?? 0, tone: "violet" },
            { value: t.closed[i] ?? 0, tone: "active" },
          ],
        }))}
        from={t.from}
        to={end}
        label={`Issues opened and closed each ${t.unit} in ${span}`}
      />
      <Legend
        items={[
          { label: `Opened a ${t.unit}`, tone: "violet" },
          { label: `Closed a ${t.unit}`, tone: "active" },
        ]}
      />
      <SecHead
        level={3}
        title="Open backlog"
        sub={`Issues open at the end of each ${t.unit}.`}
      />
      <TimeColumns
        bars={ats.map((at, i) => ({ at, value: Math.max(0, t.open[i] ?? 0), tone: "slate" }))}
        from={t.from}
        to={end}
        label={`Issues open at the end of each ${t.unit} in ${span}`}
      />
    </Col>
  );
}

function People({ s, span }: { s: IssueStats; span: string }) {
  return (
    <Col>
      <SecHead
        title="Who opens and closes them"
        sub={`Issues each person opened in ${span}, and those their merged pull requests closed.`}
      />
      {s.people.length === 0 ? (
        <SectionState title="Nobody opened or closed an issue in this Window" minHeight={120} />
      ) : (
        <Rows label="People and their issues">
          {s.people.map((p) => (
            <div key={p.login} role="listitem" className="flex items-center gap-4 py-2">
              <PersonLink login={p.login} className="min-w-0 flex-1 truncate t-body-m text-ink">
                {p.login}
              </PersonLink>
              <EntityLink to={to.issuesBy(p.login)} className="t-body text-ink-2 hover:underline">
                {many(p.opened, "issue opened", "issues opened")}
              </EntityLink>
              <EntityLink to={to.pullsBy(p.login)} className="t-body text-ink-2 hover:underline">
                {many(p.closedByPulls, "closed by their pulls", "closed by their pulls")}
              </EntityLink>
            </div>
          ))}
        </Rows>
      )}
    </Col>
  );
}

function IssueTable({ route, go, meta }: Pick<ScreenProps, "route" | "go" | "meta">) {
  const git = useGit();
  const ask = issueAskOf(route, meta.window);
  const list = useQuery(issuesQuery(git, ask));
  const l = list.data;
  const state = shownOf(route.state);
  return (
    <>
      <SecHead
        title="Issues"
        count={l ? grouped(l.total) : undefined}
        sub={l ? `${grouped(l.counts.open)} open, ${grouped(l.counts.closed)} closed` : undefined}
        right={
          <span className="flex flex-wrap items-center gap-2">
            <Segmented
              label="State"
              value={state}
              onChange={(v) => go({ state: v === "all" ? undefined : v, page: undefined }, true)}
              options={[
                { value: "all", label: "All" },
                { value: "open", label: "Open" },
                { value: "closed", label: "Closed" },
              ]}
            />
            <FilterField
              label="Find issues"
              name="issues"
              value={route.q ?? ""}
              placeholder="Words or #number"
              onChange={(q) => go({ q: q || undefined, page: undefined }, true)}
            />
          </span>
        }
      />
      {route.author && (
        <Button size="sm" onClick={() => go({ author: undefined, page: undefined })}>
          {`Opened by ${route.author} ×`}
        </Button>
      )}
      {!l ? (
        <SkelRows n={8} />
      ) : l.rows.length === 0 ? (
        <SectionState title="No issue matches" minHeight={160} />
      ) : (
        <Rows label="Issues">
          {l.rows.map((i) => (
            <IssueLine key={i.number} i={i} />
          ))}
        </Rows>
      )}
      {l && l.pages > 1 && (
        <span className="flex items-center gap-2">
          <Button size="sm" disabled={l.page <= 1} onClick={() => go({ page: l.page - 1 })}>
            Newer
          </Button>
          <span className="t-small text-ink-3">{`Page ${l.page} of ${l.pages}`}</span>
          <Button size="sm" disabled={l.page >= l.pages} onClick={() => go({ page: l.page + 1 })}>
            Older
          </Button>
        </span>
      )}
    </>
  );
}

function IssueLine({ i }: { i: IssueRow }) {
  const Icon = i.state === "open" ? CircleDot : CircleCheck;
  return (
    <div role="listitem" className="flex items-center gap-3 py-2">
      <Icon
        size={16}
        aria-label={i.state === "open" ? "Open" : "Closed"}
        className={i.state === "open" ? "shrink-0 text-ink-2" : "shrink-0 text-ink-3"}
      />
      <EntityLink
        to={to.issue(i.number)}
        className="min-w-0 flex-1 truncate t-body-m text-ink no-underline hover:underline"
      >
        <span className="text-ink-3">#{i.number}</span> {i.title}
      </EntityLink>
      {i.closedBy.length > 0 && (
        <span className="t-small text-ink-3">
          closed by{" "}
          {i.closedBy.map((n, k) => (
            <span key={n}>
              {k > 0 && ", "}
              <EntityLink to={to.pull(n)} className="text-ink-2 hover:underline">
                #{n}
              </EntityLink>
            </span>
          ))}
        </span>
      )}
      <span className="t-small text-ink-3">
        {i.author ?? "someone"}, {date(i.createdAt)}
      </span>
    </div>
  );
}

function IssuePage({ number }: { number: number }) {
  const git = useGit();
  const issue = useQuery({
    queryKey: gitKey(git, "issue", number),
    queryFn: () => (git.issue as NonNullable<GitSource["issue"]>)(number),
    staleTime: 60_000,
    retry: false,
  });
  if (issue.isError)
    return (
      <Section last>
        <SectionState
          kind="empty"
          icon={CircleDot}
          title={`No issue #${number} was read`}
          text="It may be a pull request, or newer than the last read."
          action={{ label: `#${number} on GitHub`, href: `${git.github}/issues/${number}` }}
          minHeight={320}
        />
      </Section>
    );
  const d = issue.data;
  if (!d)
    return (
      <Section last>
        <Skel w={320} h={28} />
        <SkelRows n={6} />
      </Section>
    );
  return (
    <Section last label={`Issue ${d.number}`}>
      <Col>
        <IssueHead d={d} />
        <Shipped d={d} />
      </Col>
    </Section>
  );
}

function IssueHead({ d }: { d: IssueDetail }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="m-0 t-display text-ink">
            <span className="text-ink-3">#{d.number}</span> {d.title}
          </h2>
          <Badge tone={d.state === "open" ? "active" : "violet"}>
            {d.state === "open" ? "Open" : d.reason === "not_planned" ? "Not planned" : "Closed"}
          </Badge>
          {d.labels.map((l) => (
            <Badge key={l.name} outline>
              {l.name}
            </Badge>
          ))}
        </span>
        <p className="m-0 t-body text-ink-2">
          <PersonLink login={d.author} className="font-medium text-ink">
            {d.author ?? "Someone"}
          </PersonLink>{" "}
          opened it {date(d.createdAt)}
          {d.closedAt !== null && `, closed ${date(d.closedAt)}`}
          {d.comments !== null && ` · ${many(d.comments, "comment", "comments")}`}
        </p>
      </div>
      <Button icon={GitHubMark} href={d.url} external>
        On GitHub
      </Button>
    </div>
  );
}

function Shipped({ d }: { d: IssueDetail }) {
  return (
    <Columns>
      <Col>
        <SecHead
          level={3}
          title="Closed by"
          sub="Pull requests that say they close it, from their description or a closing keyword."
        />
        {d.pulls.length === 0 ? (
          <SectionState title="No pull request says it closes this issue" minHeight={120} />
        ) : (
          <Rows label="Pull requests that close it">
            {d.pulls.map((p) => (
              <div key={p.number} role="listitem" className="flex items-center gap-3 py-2">
                <EntityLink
                  to={to.pull(p.number)}
                  className="min-w-0 flex-1 truncate t-body-m text-ink no-underline hover:underline"
                >
                  <span className="text-ink-3">#{p.number}</span> {p.title}
                </EntityLink>
                <span className="t-small text-ink-3">{p.state}</span>
                {p.mergeCommit && (
                  <EntityLink to={to.commit(p.mergeCommit)} className="t-small text-ink-2">
                    {p.mergeCommit.slice(0, 7)}
                  </EntityLink>
                )}
              </div>
            ))}
          </Rows>
        )}
      </Col>
      <Col>
        <SecHead
          level={3}
          title="What shipped it"
          sub={
            d.commit
              ? `${many(d.commit.filesTotal, "file", "files")} changed by ${d.commit.sha.slice(0, 7)}${d.commit.released ? "" : ", in no release yet"}.`
              : "The merge commit of the first merged pull request, when the Report has it."
          }
          right={
            d.commit?.released ? (
              <EntityLink to={to.release(d.commit.released)} className="t-body-m text-ink">
                {`Released in ${d.commit.released}`}
              </EntityLink>
            ) : undefined
          }
        />
        {d.commit && (
          <Rows label="Files it changed">
            {d.commit.files.slice(0, 12).map((f) => (
              <div key={f.path} role="listitem" className="py-1.5">
                <FileCell path={f.path} to={to.file(f.path)} meta={f.change} />
              </div>
            ))}
          </Rows>
        )}
      </Col>
    </Columns>
  );
}

/** The Issues screen while it loads. */
export function IssuesSkeleton() {
  return (
    <div className="flex w-full flex-col">
      <Section>
        <Skel w={220} h={20} />
        <Skel w="100%" h={198} />
      </Section>
      <Section last>
        <SkelRows n={8} />
      </Section>
    </div>
  );
}
