import { useState, type ComponentType, type ReactNode } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  Award,
  Eye,
  GitBranch,
  GitFork,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  Hash,
  MessageSquareWarning,
  ShieldAlert,
  Star,
  Tag,
  ThumbsUp,
  Upload,
  UserRound,
  Zap,
  type LucideProps,
} from "lucide-react";
import { PRODUCT, type Profile } from "@commitscape/data";
import { compact, grouped } from "@commitscape/ui";
import {
  Badge,
  Cell,
  Col,
  Count,
  Delta,
  Fact,
  GitHubMark,
  HeatScale,
  heatCap,
  Hero,
  Ledger,
  LineState,
  Meter,
  MoreLink,
  PersonCell,
  Rows,
  SecHead,
  Section,
  SectionState,
  Segmented,
  Skel,
  SkelBars,
  SkelLedger,
  SkelRows,
  Th,
  Tr,
} from "@commitscape/ui/sheet";
import { Section as Part } from "#/components/Boundary";
import { useHydrated } from "#/lib/hydrated";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";
import { Calendar } from "#/components/you/Calendar";
import {
  beforeIn,
  busiest,
  daysIn,
  nextAchievements,
  outliers,
  shortDay,
  streaks,
} from "#/components/you/days";
import { WhereYouStand } from "#/components/you/Standing";
import {
  dashboardQuery,
  engineQuery,
  needsQuery,
  profileQuery,
  traitsQuery,
  youWindowQuery,
} from "#/lib/queries";

export const Route = createFileRoute("/dashboard")({
  staticData: { frame: "you" },
  validateSearch: youSearch,
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/dashboard" } });
  },
  loaderDeps: ({ search }) => ({ w: search.w }),
  loader: ({ context, deps }) => {
    const login = context.user?.login;
    void context.queryClient.prefetchQuery(dashboardQuery());
    void context.queryClient.prefetchQuery(needsQuery());
    if (login) {
      void context.queryClient.prefetchQuery(profileQuery(login));
      void context.queryClient.prefetchQuery(youWindowQuery(login, deps.w ?? "1y"));
    }
  },
  head: () => ({ meta: [{ title: `Home · ${PRODUCT}` }] }),
  component: Home,
});

const SPAN_TITLE: Record<YouSpan, string> = {
  "30d": "Your 30 days, a square a day",
  "90d": "Your 90 days, a square a day",
  "1y": "Your year, a square a day",
  all: "Every year, a square a day",
};
const BEFORE: Record<YouSpan, string> = {
  "30d": "on the 30 days before",
  "90d": "on the 90 days before",
  "1y": "on the 12 months before",
  all: "",
};

function today(): string {
  return new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

function Home() {
  const { user } = Route.useRouteContext();
  const login = user?.login ?? null;
  const span = useYouSpan();
  const hydrated = useHydrated();
  const dash = useQuery({ ...dashboardQuery(), enabled: hydrated }).data;
  const lost = hydrated && dash?.reason === "token_lost";
  return (
    <YouSpace
      title="Home"
      window={<YouWindow />}
      actions={<span className="hidden t-body text-ink-3 xl:inline">{today()}</span>}
    >
      {lost ? (
        <Section className="lg:flex-col! lg:gap-4!">
          <SecHead
            title={SPAN_TITLE[span]}
            sub="Commits, pull requests, reviews and issues, as GitHub counts them."
          />
          <LineState minHeight={214} />
        </Section>
      ) : login ? (
        <Part fallback={<HeroSkeleton />}>
          <YourYear login={login} span={span} />
        </Part>
      ) : (
        <Section>
          <SectionState
            title="GitHub has not told us your username yet"
            text="Sign out and in again so commitscape can read your work."
          />
        </Section>
      )}
      <Section>
        <Col w={560}>
          <SecHead title="Needs you" sub="Across your repositories, most pressing first." />
          {lost ? (
            <LineState minHeight={244} />
          ) : (
            <Part fallback={<SkelRows n={4} />}>
              <NeedsYou />
            </Part>
          )}
        </Col>
        <Col>
          {lost ? (
            <>
              <SecHead title="What changed" sub="In your repositories, newest first." />
              <LineState minHeight={244} />
            </>
          ) : (
            <Part fallback={<SkelRows n={5} avatar={false} />}>
              <WhatChanged login={login} />
            </Part>
          )}
        </Col>
      </Section>
      {login && (
        <Section className="lg:flex-col! lg:gap-4!">
          <SecHead
            title="Where you stand"
            sub="Your place in each view of each repository you work in. Purple marks your best place in each."
            right={<MoreLink href="/repositories">Open Repositories</MoreLink>}
          />
          <Part fallback={<SkelRows n={4} avatar={false} />}>
            <WhereYouStand login={login} you />
          </Part>
          {lost && <LineState minHeight={44} text="Private repositories need sign-in" />}
        </Section>
      )}
      {login && (
        <Section last>
          <Col w={560}>
            <SecHead
              title="Review partners"
              sub="Whose pull requests you reviewed, and who reviewed yours."
            />
            {lost ? (
              <LineState minHeight={290} />
            ) : (
              <Part fallback={<SkelRows n={4} />}>
                <Partners login={login} />
              </Part>
            )}
          </Col>
          <Col>
            {lost ? (
              <>
                <SecHead
                  title="Achievements"
                  sub="The newest you reached, and the three closest ahead."
                />
                <LineState minHeight={290} />
              </>
            ) : (
              <Part fallback={<SkelRows n={4} avatar={false} />}>
                <NextAchievements login={login} />
              </Part>
            )}
          </Col>
        </Section>
      )}
    </YouSpace>
  );
}

function HeroSkeleton() {
  return (
    <Section>
      <SkelLedger />
      <div className="flex flex-1 flex-col gap-4">
        <Skel w={220} h={16} />
        <SkelBars n={53} h={180} />
      </div>
    </Section>
  );
}

function YourYear({ login, span }: { login: string; span: YouSpan }) {
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const hydrated = useHydrated();
  const figuresQuery = useQuery({ ...youWindowQuery(login, span), enabled: hydrated });
  const engineAnswer = useQuery({ ...engineQuery(login), enabled: hydrated });
  const figures = hydrated ? figuresQuery.data : undefined;
  const engine = hydrated ? engineAnswer.data : undefined;
  const days = daysIn(profile.calendar, span === "all" ? "1y" : span);
  const all = span === "all";
  const inWindow = daysIn(profile.calendar, span);
  const contributions = inWindow.days.reduce((a, b) => a + b, 0);
  const active = inWindow.days.filter((n) => n > 0).length;
  const runs = streaks(inWindow);
  const peak = busiest(inWindow);
  const before = beforeIn(profile.calendar, span);
  const delta = before && before > 0 ? ((contributions - before) * 100) / before : null;
  const value = (n: number | null | undefined, failed = false) =>
    n === null || n === undefined ? (
      failed ? (
        <span className="t-small text-presence-gone-ink">Not read</span>
      ) : (
        <Skel w={40} h={12} />
      )
    ) : (
      grouped(n)
    );
  const repos = profile.repositories.length;
  return (
    <Hero
      ledger={
        <Ledger
          label="Contributions in the Window"
          figure={grouped(contributions)}
          below={
            !all && delta !== null ? (
              <Delta value={delta} unit="%" against={BEFORE[span]} />
            ) : undefined
          }
          rows={[
            {
              label: "Pull requests merged",
              value: value(figures?.prsMerged, figuresQuery.isError),
            },
            { label: "Reviews given", value: value(figures?.reviews, figuresQuery.isError) },
            { label: "Commits", value: value(figures?.commits, figuresQuery.isError) },
            {
              label: "Active days",
              value: grouped(active),
              aux: `of ${grouped(inWindow.days.length)}`,
            },
            {
              label: "Surviving Lines",
              value:
                engine?.surviving != null ? (
                  compact(engine.surviving)
                ) : engineAnswer.isError || (engine && engine.surviving == null) ? (
                  <span className="t-small text-ink-3">Not counted</span>
                ) : (
                  <Skel w={40} h={12} />
                ),
              explain:
                "Lines of yours at the heads of the repositories commitscape has read, that blame still gives to you.",
            },
          ]}
        />
      }
      head={
        <SecHead
          title={SPAN_TITLE[span]}
          sub={`Commits, pull requests, reviews and issues${repos > 0 ? ` across ${repos} ${repos === 1 ? "repository" : "repositories"}` : ""}${all ? ", the last 12 months drawn" : ""}.`}
        />
      }
      chart={
        contributions === 0 && !all ? (
          <SectionState
            title="No contributions in this Window"
            text="GitHub counts none for these days. Try a longer Window."
            minHeight={150}
          />
        ) : (
          <Calendar days={days} label={`Contributions a day, ${grouped(contributions)} in all`} />
        )
      }
      foot={
        <>
          {runs.longest && (
            <Fact
              label="Longest streak"
              value={`${runs.longest.length} ${runs.longest.length === 1 ? "day" : "days"}`}
              aux={
                runs.longest.length > 1
                  ? `${shortDay(runs.longest.from)} – ${shortDay(runs.longest.to)}`
                  : shortDay(runs.longest.from)
              }
            />
          )}
          {runs.current && (
            <Fact
              label="Current streak"
              value={`${runs.current.length} ${runs.current.length === 1 ? "day" : "days"}`}
              aux={`since ${shortDay(runs.current.from)}`}
            />
          )}
          {peak && <Fact label="Busiest day" value={grouped(peak.n)} aux={shortDay(peak.day)} />}
        </>
      }
      footRight={<CalendarKey days={days} />}
    />
  );
}

type Icon = ComponentType<LucideProps>;

function CalendarKey({ days }: { days: ReturnType<typeof daysIn> }) {
  const cap = heatCap(days.days);
  const top = Math.max(0, ...days.days);
  const over = outliers(days).sort((a, b) => b.n - a.n)[0];
  return (
    <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
      <HeatScale low="1" high={`${grouped(cap)}${top > cap ? "+" : ""} a day`} />
      {over && (
        <span className="inline-flex items-center gap-1.5 t-small text-ink-2">
          <span
            aria-hidden
            className="size-2.5 rounded-[2px] border-[1.5px] border-(--cat-pink) bg-(--heat-5)"
          />
          {grouped(over.n)} on {shortDay(over.day)}, over the scale
        </span>
      )}
    </span>
  );
}

type Need = Awaited<ReturnType<ReturnType<typeof needsQuery>["queryFn"] & {}>>["items"][number];

const NEED_SHOWN = 6;

function ago(seconds: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - seconds);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

const repoName = (id: string) => id.split("/")[1] ?? id;
const fileName = (path: string) => path.split("/").at(-1) ?? path;

function needView(n: Need): {
  icon: Icon;
  kind: string;
  title: ReactNode;
  meta: string;
  href: string;
  action?: string;
  badge?: ReactNode;
} {
  switch (n.kind) {
    case "review":
      return {
        icon: GitPullRequestArrow,
        kind: "Review requested",
        title: n.title,
        meta: `#${n.number} in ${repoName(n.repo)}${n.who ? `, by ${n.who}` : ""}, ${ago(n.at)}`,
        href: n.url,
        action: "Review",
      };
    case "changes":
      return {
        icon: MessageSquareWarning,
        kind: "Changes requested",
        title: n.title,
        meta: `#${n.number} in ${repoName(n.repo)}${n.who ? `, by ${n.who}` : ""}, ${ago(n.at)}`,
        href: n.url,
        action: "Open",
      };
    case "approved":
      return {
        icon: ThumbsUp,
        kind: "Approved, not merged",
        title: n.title,
        meta: `#${n.number} in ${repoName(n.repo)}${n.who ? `, by ${n.who}` : ""}, ${ago(n.at)}`,
        href: n.url,
        action: "Open",
      };
    case "vulnerable":
      return {
        icon: ShieldAlert,
        kind: "Vulnerable dependency",
        title: `${n.name}${n.version ? ` ${n.version}` : ""}`,
        meta: `in ${repoName(n.repo)}${n.fixed ? `, fixed in ${n.fixed}` : ", no fixed version yet"}`,
        href: `/gh/${n.repo}?screen=deps`,
        badge: (
          <Badge
            tone={
              n.severity === "critical" || n.severity === "high"
                ? "gone"
                : n.severity === "medium"
                  ? "quiet"
                  : undefined
            }
          >
            {n.severity === "unknown"
              ? "Unrated"
              : n.severity[0]?.toUpperCase() + n.severity.slice(1)}
          </Badge>
        ),
      };
    case "hotspot":
      return {
        icon: Zap,
        kind: "Hotspot without an owner",
        title: fileName(n.path),
        meta: `in ${repoName(n.repo)}. ${n.owner} is Gone; ${grouped(n.yours)} of its ${grouped(n.commits)} commits are yours`,
        href: `/gh/${n.repo}?screen=risk`,
      };
  }
}

function NeedsYou() {
  const { data } = useSuspenseQuery(needsQuery());
  const [all, setAll] = useState(false);
  if (data.items.length === 0)
    return data.github === "failed" ? (
      <SectionState
        kind="error"
        title="GitHub could not be asked"
        text="Review requests are read from GitHub with your sign-in. The rest of the list is clear."
        minHeight={200}
      />
    ) : (
      <SectionState
        kind="clear"
        title="Nothing needs you"
        text="No reviews wait on you, no dependency you maintain is vulnerable and every Hotspot you work in has an owner."
        minHeight={200}
      />
    );
  const shown = all ? data.items : data.items.slice(0, NEED_SHOWN);
  return (
    <div className="flex flex-col">
      <span className="sr-only">{data.items.length} things need you</span>
      <Rows label="What needs you">
        {shown.map((n, i) => {
          const v = needView(n);
          const external = v.href.startsWith("http");
          return (
            <a
              key={i}
              href={v.href}
              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="row-hover group flex min-h-[60px] items-center gap-3 rounded-md px-2 py-2.5 no-underline"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-rule text-ink-2">
                <v.icon size={16} strokeWidth={1.75} aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate t-body-m text-ink">{v.title}</span>
                <span className="truncate t-small text-ink-3">
                  <span className="t-small-m text-ink-2">{v.kind}</span> {v.meta}
                </span>
              </span>
              {v.badge}
              {v.action && (
                <span className="hidden h-[26px] shrink-0 items-center rounded-md border border-rule-strong px-[9px] t-small-m text-ink shadow-xs group-hover:bg-hover sm:inline-flex">
                  {v.action}
                </span>
              )}
            </a>
          );
        })}
      </Rows>
      {data.items.length > NEED_SHOWN && (
        <div className="flex h-9 items-center border-t border-rule px-2">
          <MoreLink onClick={() => setAll((a) => !a)}>
            {all ? "Show fewer" : `${data.items.length - NEED_SHOWN} more`}
          </MoreLink>
        </div>
      )}
    </div>
  );
}

type Event = Awaited<
  ReturnType<ReturnType<typeof dashboardQuery>["queryFn"] & {}>
>["events"][number];

const EVENT: Record<string, { icon: Icon; verb: string; object?: (e: Event) => string | null }> = {
  push: {
    icon: Upload,
    verb: "pushed",
    object: (e) =>
      e.count ? `${grouped(e.count)} ${e.count === 1 ? "commit" : "commits"}` : "a new head",
  },
  first_commit: { icon: UserRound, verb: "made their first commit" },
  pr_opened: { icon: GitPullRequest, verb: "opened", object: (e) => e.title },
  pr_reopened: { icon: GitPullRequest, verb: "reopened", object: (e) => e.title },
  pr_merged: { icon: GitMerge, verb: "merged", object: (e) => e.title },
  pr_closed: { icon: GitPullRequest, verb: "closed", object: (e) => e.title },
  review: { icon: Eye, verb: "reviewed", object: (e) => e.title },
  release: { icon: Tag, verb: "released", object: (e) => e.title },
  star: {
    icon: Star,
    verb: "starred it",
    object: (e) => (e.count ? `, star ${grouped(e.count)}` : null),
  },
  fork: { icon: GitFork, verb: "forked it", object: (e) => e.title },
  branch_created: { icon: GitBranch, verb: "made the branch", object: (e) => e.title },
  branch_deleted: { icon: GitBranch, verb: "deleted the branch", object: (e) => e.title },
  tag_created: { icon: Hash, verb: "tagged", object: (e) => e.title },
  tag_deleted: { icon: Hash, verb: "deleted the tag", object: (e) => e.title },
};

type Feed = "all" | "yours" | "releases";

const FEED_SHOWN = 7;

function dayGroup(at: number): string {
  const d = new Date(at * 1000);
  const now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "Earlier this week";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function when(at: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - at);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 6 * 3600) return `${Math.round(s / 3600)}h`;
  const d = new Date(at * 1000);
  if (s < 2 * 86_400) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("en-GB", { weekday: "short" });
}

function WhatChanged({ login }: { login: string | null }) {
  const { data } = useSuspenseQuery(dashboardQuery());
  const [feed, setFeed] = useState<Feed>("all");
  const events = data.events
    .filter((e) =>
      feed === "yours"
        ? !!login && e.actor?.toLowerCase() === login.toLowerCase()
        : feed === "releases"
          ? e.kind === "release" || e.kind === "tag_created"
          : true,
    )
    .slice(0, FEED_SHOWN);
  const groups: { label: string; items: Event[] }[] = [];
  for (const e of events) {
    const label = dayGroup(e.at);
    const g = groups.at(-1);
    if (g?.label === label) g.items.push(e);
    else groups.push({ label, items: [e] });
  }
  return (
    <>
      <SecHead
        title="What changed"
        sub="In your repositories, newest first."
        right={
          <Segmented
            label="What changed"
            value={feed}
            onChange={setFeed}
            options={[
              { value: "all", label: "All" },
              { value: "yours", label: "Yours" },
              { value: "releases", label: "Releases" },
            ]}
          />
        }
      />
      {events.length === 0 ? (
        data.reason ? (
          <SectionState
            kind="error"
            title="Your repositories could not be listed"
            text={
              data.reason === "token_lost"
                ? "GitHub no longer accepts your sign-in. Sign in again to list them."
                : "GitHub did not answer. Try again in a few minutes."
            }
            minHeight={244}
            fill
          />
        ) : data.accounts.length === 0 ? (
          <SectionState
            icon={GitHubMark}
            title="The GitHub App is not installed yet"
            text="Install it on your account or an organisation, and what happens in those repositories shows here."
            action={
              data.install ? { label: "Install the GitHub App", href: data.install } : undefined
            }
            minHeight={244}
            fill
          />
        ) : (
          <SectionState
            kind="clear"
            title="Nothing new"
            text={`No pushes, pull requests, reviews or releases ${feed === "all" ? "" : feed === "yours" ? "of yours " : "as releases "}in your ${data.repositories.length} ${data.repositories.length === 1 ? "repository" : "repositories"} lately.`}
            minHeight={244}
            fill
          />
        )
      ) : (
        <div className="flex flex-col gap-1">
          {groups.map((g) => (
            <div key={g.label} className="flex flex-col">
              <div className="flex h-7 items-center gap-2">
                <span className="t-small-m text-ink-2">{g.label}</span>
                <span className="inline-flex h-[18px] items-center rounded-full bg-hover px-1.5 text-[11px] leading-[14px] font-medium text-ink-3 tabular-nums">
                  {g.items.length}
                </span>
                <span aria-hidden className="h-px flex-1 bg-rule" />
              </div>
              {g.items.map((e) => {
                const kind = EVENT[e.kind] ?? { icon: Hash, verb: e.kind.replace(/_/g, " ") };
                const object = kind.object?.(e) ?? null;
                const body = (
                  <>
                    <kind.icon
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden
                      className="mt-0.5 shrink-0 text-ink-3"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="line-clamp-1 t-body text-ink-2">
                        <span className="font-medium text-ink">{e.actor ?? "Someone"}</span>{" "}
                        {kind.verb}{" "}
                        {object && <span className="font-medium text-ink">{object}</span>}
                      </span>
                      <span className="truncate t-small text-ink-3">{repoName(e.repo)}</span>
                    </span>
                    <span className="shrink-0 t-small text-ink-3 tabular-nums">{when(e.at)}</span>
                  </>
                );
                return e.url ? (
                  <a
                    key={e.id}
                    href={e.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="row-hover flex gap-2.5 rounded-md px-2 py-2 no-underline"
                  >
                    {body}
                  </a>
                ) : (
                  <div key={e.id} className="flex gap-2.5 px-2 py-2">
                    {body}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const PARTNERS = 5;

function Partners({ login }: { login: string }) {
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const sampled = profile.read.reviewed;
  return (
    <div className="flex flex-col gap-3">
      <PartnerRows partners={profile.partners} you />
      <p className="m-0 t-small text-ink-3">
        A sample: up to 50 of your reviews in each repository each year
        {sampled ? `, and the reviews on your last ${grouped(sampled)} pull requests` : ""}.
      </p>
    </div>
  );
}

/** Review partners: whose pull requests a person reviewed, and who reviewed theirs, each on a Meter. */
function PartnerRows({ partners, you = false }: { partners: Profile["partners"]; you?: boolean }) {
  if (partners.length === 0)
    return (
      <SectionState
        icon={UserRound}
        title="No review partners yet"
        text={
          you
            ? "Nobody has reviewed your pull requests, and you have reviewed nobody's, as far as GitHub shows."
            : "GitHub shows no reviews either way."
        }
        minHeight={180}
      />
    );
  const shown = partners.slice(0, PARTNERS);
  const max = Math.max(1, ...shown.flatMap((p) => [p.reviewedTheirs, p.reviewedYours]));
  const rest = partners.slice(PARTNERS);
  const restReviews = rest.reduce((s, p) => s + p.reviewedTheirs, 0);
  const meter = (n: number, tone: "brand" | "teal") => (
    <Cell w={156} className="gap-2.5">
      <span className="w-6 text-end t-body-m text-ink tabular-nums">{n}</span>
      <Meter value={n} max={max} tone={tone} className="flex-1" />
    </Cell>
  );
  return (
    <div className="flex flex-col overflow-x-auto">
      <div className="flex min-w-[480px] flex-col">
        <Th>
          <Cell grow>Person</Cell>
          <Cell w={156}>{you ? "You reviewed" : "They reviewed"}</Cell>
          <Cell w={156}>{you ? "Reviewed you" : "Reviewed them"}</Cell>
        </Th>
        <Rows className="border-t border-rule">
          {shown.map((p) => (
            <Tr key={p.login} href={`/u/${p.login}`}>
              <Cell grow>
                <PersonCell login={p.login} name={p.login} size={24} />
              </Cell>
              {meter(p.reviewedTheirs, "brand")}
              {meter(p.reviewedYours, "teal")}
            </Tr>
          ))}
          {rest.length > 0 && (
            <Tr small>
              <span className="t-small text-ink-3">
                {restReviews > 0
                  ? `${grouped(restReviews)} more ${restReviews === 1 ? "review" : "reviews"} went to `
                  : "And "}
                {rest.length} other {rest.length === 1 ? "person" : "people"}
              </span>
            </Tr>
          )}
        </Rows>
      </div>
    </div>
  );
}

const ACHIEVEMENT_ICON: Record<string, Icon> = {
  "streak-30": Zap,
  "streak-100": Zap,
  "prs-100": GitPullRequest,
  "prs-1000": GitPullRequest,
  "reviews-100": Eye,
  "reviews-1000": Eye,
  "surviving-10k": Award,
  "survivor-5y": Award,
};

function NextAchievements({ login }: { login: string }) {
  const { data: traits } = useSuspenseQuery(traitsQuery(login));
  const { data: profile } = useSuspenseQuery(profileQuery(login));
  const hydrated = useHydrated();
  const engineAnswer = useQuery({ ...engineQuery(login), enabled: hydrated }).data;
  const engine = hydrated ? (engineAnswer ?? null) : null;
  const all = traits.achievements;
  const earned = all.filter((a) => a.earned);
  const newest = [...earned].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))[0];
  const next = nextAchievements(all, profile.totals, engine, null, profile.fetchedAt).slice(0, 3);
  return (
    <div className="flex flex-col gap-3">
      <SecHead
        title={
          <span className="inline-flex items-center gap-2">
            Achievements <Count n={`${earned.length} of ${all.length}`} />
          </span>
        }
        sub="The newest you reached, and the three closest ahead."
        right={<MoreLink href={`/u/${login}#achievements`}>All {all.length}</MoreLink>}
      />
      {!newest && next.length === 0 ? (
        <SectionState
          icon={Award}
          title="No Achievements to show yet"
          text="Merge, review and keep a streak; each one you reach shows here with its day."
          minHeight={200}
          fill
        />
      ) : (
        <Rows label="Achievements">
          {newest && (
            <div className="flex min-h-[60px] items-center gap-3 px-2 py-2">
              <Medal id={newest.id} reached />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate t-body-m text-ink">{newest.title}</span>
                {newest.detail && (
                  <span className="truncate t-small text-ink-3">{newest.detail}</span>
                )}
              </span>
              {newest.at && (
                <span className="shrink-0 t-small text-ink-3 tabular-nums">
                  {new Date(newest.at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              )}
            </div>
          )}
          {next.map((a) => (
            <div key={a.id} className="flex min-h-[56px] items-center gap-3 px-2 py-2">
              <Medal id={a.id} />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate t-body-m text-ink">{a.title}</span>
                  <span className="shrink-0 t-small text-ink-2 tabular-nums">{a.text}</span>
                </span>
                <Meter value={a.value} max={a.goal} label={a.title} />
              </span>
            </div>
          ))}
        </Rows>
      )}
    </div>
  );
}

function Medal({ id, reached = false }: { id: string; reached?: boolean }) {
  const I = ACHIEVEMENT_ICON[id] ?? Award;
  return (
    <span
      className={`grid size-9 shrink-0 place-items-center rounded-full ${reached ? "bg-brand-100 text-brand-600" : "bg-sunken text-ink-3"}`}
    >
      <I size={16} strokeWidth={1.75} aria-hidden />
    </span>
  );
}
