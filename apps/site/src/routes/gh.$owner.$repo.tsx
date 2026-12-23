import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Share } from "lucide-react";
import { Button as SheetButton, GitHubMark, RuleH } from "@commitscape/ui/sheet";
import { Button, Notice } from "@commitscape/ui/ds";
import {
  FAILURE_WORDS,
  OVERVIEW_TOP,
  PRODUCT,
  type BuildProgress,
  type BuildStep,
  type GitStatus,
  type Lookup,
} from "@commitscape/data";
import {
  App,
  CARDS,
  dataQuery,
  date,
  GIT_SCREENS,
  gitKeyOf,
  hallOfFameCardSize,
  InlineLink,
  paramsOf,
  primaryRequest,
  pullOpenAskOf,
  pullStatsAskOf,
  pullTableAskOf,
  queryOf,
  screensOf,
  BADGE_HEIGHT,
  BADGE_TITLES,
  badgeWidth,
  notBuilt,
  REPO_ACTIVITY_SIZE,
  REPO_BADGES,
  REPO_CARDS,
  REPO_COMPACT_SIZE,
  REPO_STATS_SIZE,
  repoFacesCardSize,
  SCREEN_SKELETONS,
  ScreenColumn,
  SourceContext,
  TITLES,
  toRoute,
  toSearch,
  Workspace,
  type Route as Where,
  type BuildState,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { startBuild } from "#/functions/repos";
import {
  buildProgressQuery,
  gitStatusQuery,
  lookupQuery,
  mySettingsQuery,
  reportHeadQuery,
  running,
} from "#/lib/queries";
import { useReportedHref } from "#/lib/reported";
import { getPull, getPulls, getPullStats, getPullWaits } from "#/functions/pulls";
import { gitId, prefetchTree, siteGit, warmCode } from "#/lib/git-source";
import { DigestHooks } from "#/components/DigestHooks";
import { PullConversation } from "#/components/PullConversation";
import { siteSource } from "#/lib/source";
import { signIn } from "#/lib/auth-client";
import { useRemember } from "#/lib/recent";
import { Building, BuildSteps } from "#/components/Building";
import { leftWords } from "#/lib/build";
import { Missing } from "#/components/Missing";
import { ShareCopy } from "#/components/ShareCopy";
import { ShareButton } from "#/components/ShareDialog";
import type { CardChoice } from "#/components/CardStudio";

export const Route = createFileRoute("/gh/$owner/$repo")({
  staticData: { frame: "workspace" },
  validateSearch: (search: Record<string, unknown>) => toSearch(search),
  loaderDeps: ({ search }) => ({
    screen: search.screen,
    path: search.path,
    pr: search.pr,
    state: search.state,
    by: search.by,
    q: search.q,
    page: search.page,
    per: search.per,
    window: search.window,
    from: search.from,
    to: search.to,
    person: search.person,
    folder: search.folder,
    id: search.id,
    code: search.code,
    author: search.author,
    label: search.label,
    size: search.size,
    review: search.review,
    stale: search.stale,
    draft: search.draft,
  }),
  loader: async ({ params, context, deps }) => {
    const lookup = await context.queryClient.ensureQueryData(
      lookupQuery(params.owner, params.repo),
    );
    if (lookup.id !== `${params.owner}/${params.repo}`.toLowerCase())
      throw redirect({
        to: "/gh/$owner/$repo",
        params: { owner: lookup.owner, repo: lookup.name },
        search: true,
        replace: true,
      });
    if (lookup.report && context.user && deps.window === undefined && deps.from === undefined) {
      const at = lookup.report.at;
      const [chosen, head] = await Promise.all([
        context.queryClient.ensureQueryData(mySettingsQuery()).catch(() => null),
        context.queryClient
          .ensureQueryData(reportHeadQuery(params.owner, params.repo, at))
          .catch(() => null),
      ]);
      if (chosen?.window && head?.meta.windows.includes(chosen.window))
        throw redirect({
          to: "/gh/$owner/$repo",
          params,
          search: (prev) => toSearch({ ...prev, window: chosen.window ?? undefined }),
          replace: true,
        });
    }
    if (lookup.report)
      await warm(context.queryClient, params.owner, params.repo, lookup.report.at, deps);
    return {
      name: `${lookup.owner}/${lookup.name}`,
      description: lookup.facts?.description ?? null,
      card: !!lookup.report && lookup.access === "public",
      origin: context.origin ?? "",
      screen: toRoute(deps).screen,
    };
  },
  head: ({ loaderData, params }) => {
    const name = loaderData?.name ?? `${params.owner}/${params.repo}`;
    const title =
      loaderData && loaderData.screen !== "overview"
        ? `${TITLES[loaderData.screen]} · ${name} · ${PRODUCT}`
        : `${name} on ${PRODUCT}`;
    const words = loaderData?.description || "Who built it, and how each of them stands.";
    return {
      meta: [
        { title },
        { name: "description", content: words },
        { property: "og:title", content: title },
        { property: "og:description", content: words },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        {
          property: "og:url",
          content: `${loaderData?.origin ?? ""}/gh/${params.owner}/${params.repo}`,
        },
        ...(loaderData?.card
          ? [
              {
                property: "og:image",
                content: `${loaderData.origin}/api/cards/gh/${params.owner}/${params.repo}/hall-of-fame.png`,
              },
            ]
          : []),
      ],
    };
  },
  component: Repository,
});

type Deps = Partial<
  Record<
    | "screen"
    | "path"
    | "state"
    | "by"
    | "q"
    | "window"
    | "folder"
    | "code"
    | "author"
    | "label"
    | "size"
    | "review"
    | "stale"
    | "draft",
    string | undefined
  > &
    Record<"pr" | "page" | "from" | "to" | "person" | "id", number | undefined>
>;

async function warm(
  queryClient: ReturnType<typeof useQueryClient>,
  owner: string,
  repo: string,
  at: number,
  deps: Deps,
): Promise<void> {
  const [status, head] = await Promise.all([
    queryClient.ensureQueryData(gitStatusQuery(owner, repo, at)).catch(() => null),
    queryClient.ensureQueryData(reportHeadQuery(owner, repo, at)).catch(() => null),
  ]);
  if (head) {
    const route = toRoute(deps);
    const source = siteSource(owner, repo, head.at, head.meta, head.ranges);
    const first = [
      queryClient.prefetchQuery(
        dataQuery(source, "/api/overview", { window: "all", top: OVERVIEW_TOP }),
      ),
    ];
    if (route.screen === "overview")
      for (const path of ["/api/outline", "/api/ages", "/api/deps"])
        first.push(queryClient.prefetchQuery(dataQuery(source, path, {})));
    if (typeof window === "undefined") await Promise.all(first);
    const asked = primaryRequest(route, paramsOf(route, head.meta));
    if (asked) void queryClient.prefetchQuery(dataQuery(source, asked[0], asked[1]));
  }
  if (!status) return;
  const id = gitId(owner, repo, status.builtAt);
  if (toRoute(deps).screen === "overview") {
    const ask = pullStatsAskOf(toRoute(deps), head?.meta.window);
    const numbers = Promise.all([
      queryClient.prefetchQuery({
        queryKey: gitKeyOf(id, "pull-stats", JSON.stringify(ask)),
        queryFn: () => getPullStats({ data: { owner, repo, ...ask } }),
        staleTime: 60_000,
      }),
      queryClient.prefetchQuery({
        queryKey: gitKeyOf(id, "pull-waits", JSON.stringify(ask)),
        queryFn: () => getPullWaits({ data: { owner, repo, ...ask } }),
        staleTime: 60_000,
      }),
    ]);
    if (typeof window === "undefined") await numbers;
  }
  if (deps.screen === "pulls") {
    const work =
      deps.pr !== undefined
        ? queryClient.ensureQueryData({
            queryKey: gitKeyOf(id, "pull", deps.pr),
            queryFn: () => getPull({ data: { owner, repo, number: deps.pr as number } }),
            staleTime: 60_000,
          })
        : Promise.all([
            ...[
              pullOpenAskOf(deps, head?.meta.window),
              pullTableAskOf(deps, head?.meta.window),
            ].map((ask) =>
              queryClient.ensureQueryData({
                queryKey: gitKeyOf(id, "pulls", JSON.stringify(ask)),
                queryFn: () => getPulls({ data: { owner, repo, ...ask } }),
                staleTime: 60_000,
              }),
            ),
            queryClient.ensureQueryData({
              queryKey: gitKeyOf(
                id,
                "pull-stats",
                JSON.stringify(pullStatsAskOf(deps, head?.meta.window)),
              ),
              queryFn: () =>
                getPullStats({ data: { owner, repo, ...pullStatsAskOf(deps, head?.meta.window) } }),
              staleTime: 60_000,
            }),
          ]);
    await work.catch(() => null);
  }
  if (deps.code && deps.code !== "/" && !deps.code.endsWith("/")) {
    const code = warmCode(queryClient, owner, repo, status, deps.code).catch(() => null);
    if (typeof window === "undefined") await code;
  }
}

const github = (owner: string, repo: string) => `https://github.com/${owner}/${repo}`;

function GitHubButton({ owner, repo }: { owner: string; repo: string }) {
  return (
    <SheetButton
      variant="ghost"
      icon={GitHubMark}
      label="Open on GitHub"
      href={github(owner, repo)}
      external
    />
  );
}

const STEP_WORDS: Record<BuildStep, string> = {
  queued: "Waiting for its turn",
  cloning: "Fetching the history",
  reading: "Reading the history",
  uploading: "Storing the Report",
};

function buildOf(
  lookup: Lookup,
  busy: boolean,
  progress: BuildProgress | null | undefined,
  onRebuild?: () => void,
): BuildState | null {
  if (busy && lookup.build) {
    const queued = lookup.build.state === "queued";
    const doing = STEP_WORDS[queued ? "queued" : (lookup.build.step ?? "reading")];
    const left =
      progress && !queued && progress.left !== null
        ? `${leftWords(progress.left)[0]?.toUpperCase()}${leftWords(progress.left).slice(1)} left`
        : doing;
    return {
      state: queued ? "queued" : "running",
      title: lookup.report ? "Building a newer Report" : "First Build",
      progress: queued ? 0 : (progress?.percent ?? null),
      detail: [left, lookup.facts?.defaultBranch].filter(Boolean).join(" · "),
    };
  }
  if (lookup.build?.state === "failed" && !lookup.report)
    return {
      state: "failed",
      title: "The Build failed",
      detail: lookup.build.reason ? FAILURE_WORDS[lookup.build.reason] : undefined,
      onRebuild,
    };
  if (lookup.report)
    return {
      state: "built",
      title: `Read ${ago(lookup.report.at)}`,
      detail: lookup.facts?.defaultBranch ?? undefined,
      onRebuild,
    };
  return null;
}

function ago(at: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - at);
  const words = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (s < 3600) return words(Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86_400) return words(Math.round(s / 3600), "hour");
  if (s < 30 * 86_400) return words(Math.round(s / 86_400), "day");
  return `on ${date(at)}`;
}

function slotsOf(lookup: Lookup, build: BuildState | null): WorkspaceSlots {
  const language =
    lookup.facts?.languages.slice().sort((a, b) => b.bytes - a.bytes)[0]?.name ?? null;
  return {
    label: `${lookup.owner}/${lookup.name}`,
    owner: lookup.owner,
    ownerHref: `/org/${lookup.owner}`,
    name: lookup.name,
    visibility:
      lookup.access === "public"
        ? "Public"
        : lookup.status === "private" || lookup.access === "allowed"
          ? "Private"
          : null,
    language,
    stars: lookup.facts?.stars ?? null,
    license: lookup.facts?.license ?? null,
    archived: lookup.facts?.archived ?? false,
    about: lookup.facts?.description ?? null,
    build,
    actions: <GitHubButton owner={lookup.owner} repo={lookup.name} />,
    link: (r) => `/gh/${lookup.owner}/${lookup.name}${queryOf(r)}`,
  };
}

function Repository() {
  const { owner, repo } = Route.useParams();
  const where = toRoute(Route.useSearch());
  const queryClient = useQueryClient();
  const { data: lookup } = useSuspenseQuery(lookupQuery(owner, repo));
  const build = useMutation({
    mutationFn: () => startBuild({ data: { owner, repo } }),
    onSuccess: (next) => queryClient.setQueryData(lookupQuery(owner, repo).queryKey, next),
  });
  const asked = useRef(false);
  useEffect(() => {
    if (lookup.canBuild && !asked.current) {
      asked.current = true;
      build.mutate();
    }
  }, [lookup.canBuild, build]);
  useRemember(
    lookup.status === "ok" ? { kind: "repo", id: `${lookup.owner}/${lookup.name}` } : null,
  );
  const busy = running(lookup);
  const failedFirst = !lookup.report && lookup.build?.state === "failed";
  const progress = useQuery({
    ...buildProgressQuery(owner, repo, lookup.build?.id ?? ""),
    enabled: !!lookup.build && (busy || failedFirst),
  });
  const slots = slotsOf(
    lookup,
    buildOf(lookup, busy, progress.data, lookup.canBuild ? () => build.mutate() : undefined),
  );

  if (lookup.status === "not_found" && !lookup.facts)
    return <NotFound lookup={lookup} owner={owner} repo={repo} />;
  if (lookup.report)
    return (
      <Suspense
        fallback={<ReportSkeleton owner={owner} repo={repo} at={lookup.report.at} slots={slots} />}
      >
        <Report
          lookup={lookup}
          owner={owner}
          repo={repo}
          at={lookup.report.at}
          slots={slots}
          counting={!lookup.report.lines}
          notice={
            !busy || where.screen !== "overview" ? undefined : lookup.report.lines ? (
              <ReadAgain progress={progress.data} at={lookup.report.at} />
            ) : (
              <FirstBuild progress={progress.data} />
            )
          }
        />
      </Suspense>
    );
  return (
    <Workspace
      slots={
        busy
          ? { ...slots, actions: <BuildingActions owner={lookup.owner} repo={lookup.name} /> }
          : slots
      }
      route={where}
      screens={screensOf(true)}
    >
      <ScreenColumn>
        <Building
          lookup={lookup}
          progress={progress.data ?? undefined}
          problem={problemOf(
            lookup,
            owner,
            repo,
            build.error?.message ?? null,
            lookup.canBuild ? () => build.mutate() : undefined,
          )}
        />
      </ScreenColumn>
    </Workspace>
  );
}

/** Above the Overview of a first Build's Report that is still counting its lines: the Build step by step, as the screen's first section. */
function FirstBuild({ progress }: { progress: BuildProgress | null | undefined }) {
  return (
    <div className="flex flex-col gap-7 pt-7">
      <BuildSteps progress={progress ?? undefined} />
      <div className="-mx-4 sm:-mx-sheet-pad">
        <RuleH />
      </div>
    </div>
  );
}

/** Above the Overview while a newer Report is built: what is on screen is the one before, and the steps of the new one on asking. */
function ReadAgain({ progress, at }: { progress: BuildProgress | null | undefined; at: number }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="-mx-4 sm:-mx-sheet-pad">
      <Notice
        kind="reading"
        action={{
          label: shown ? "Hide the steps" : "See the steps",
          onClick: () => setShown((s) => !s),
        }}
      >
        Reading the new commits. Until then this is what was read {ago(at)}, complete.
      </Notice>
      {shown && (
        <div className="px-4 py-6 sm:px-sheet-pad">
          <BuildSteps progress={progress ?? undefined} />
        </div>
      )}
    </div>
  );
}

function BuildingActions({ owner, repo }: { owner: string; repo: string }) {
  return (
    <>
      <GitHubButton owner={owner} repo={repo} />
      <span title="Share, after the Build" className="inline-flex">
        <SheetButton variant="secondary" icon={Share} disabled>
          Share
        </SheetButton>
      </span>
    </>
  );
}

function ReportSkeleton({
  owner,
  repo,
  at,
  slots,
}: {
  owner: string;
  repo: string;
  at: number;
  slots: WorkspaceSlots;
}) {
  const where = toRoute(Route.useSearch());
  const Screen = SCREEN_SKELETONS[where.screen];
  const { data: git } = useQuery(gitStatusQuery(owner, repo, at));
  return (
    <Workspace slots={slots} route={where} screens={screensOf(!!git)}>
      <div aria-busy="true" aria-label="Loading the Report">
        <ScreenColumn wide={where.screen === "universe"}>
          <Screen route={where} />
        </ScreenColumn>
      </div>
    </Workspace>
  );
}

function Report({
  lookup,
  owner,
  repo,
  at,
  slots: base,
  notice,
  counting,
}: {
  lookup: Lookup;
  owner: string;
  repo: string;
  at: number;
  slots: WorkspaceSlots;
  notice?: ReactNode;
  counting: boolean;
}) {
  const asked = toRoute(Route.useSearch());
  const queryClient = useQueryClient();
  const { data: status } = useQuery(gitStatusQuery(owner, repo, at));
  const git = useMemo(
    () =>
      status
        ? siteGit(owner, repo, status, (number) => (
            <PullConversation owner={owner} repo={repo} number={number} />
          ))
        : null,
    [owner, repo, status],
  );
  const where =
    git || !GIT_SCREENS.includes(asked.screen) ? asked : { ...asked, screen: "overview" as const };
  const navigate = useNavigate({ from: Route.fullPath });
  const { card } = Route.useLoaderData();
  const { data: head } = useSuspenseQuery(reportHeadQuery(owner, repo, at));
  const source = useMemo(
    () => siteSource(owner, repo, head.at, head.meta, head.ranges),
    [owner, repo, head.at, head.meta, head.ranges],
  );
  const logins = useMemo(() => new Map(head.logins), [head.logins]);
  const standing = useMemo(() => (login: string) => `/u/${login}/${owner}/${repo}`, [owner, repo]);
  const people = head.logins.length;
  const shareable = card && !head.private && people > 0;
  const go = (change: Partial<Where>, replace = false) =>
    void navigate({
      search: (prev) => toSearch({ ...prev, ...change }),
      replace,
      resetScroll: false,
    });
  const actions = (
    <>
      <GitHubButton owner={lookup.owner} repo={lookup.name} />
      <Button href={`/compare?repos=${encodeURIComponent(`${lookup.owner}/${lookup.name}`)}`}>
        Compare
      </Button>
      {card && !head.private && !counting && (
        <ShareCopy compact ask={{ kind: "report", owner: lookup.owner, repo: lookup.name }} />
      )}
      {shareable && (
        <HallShare
          owner={lookup.owner}
          repo={lookup.name}
          people={people}
          label="Share"
          variant="secondary"
        />
      )}
    </>
  );
  const { user } = useRouteContext({ from: "__root__" });
  const slots: WorkspaceSlots = {
    ...base,
    actions,
    counts: countsOf(status),
    viewer: user?.login ?? null,
    head: status?.head ?? null,
  };
  const warmCode = (e: { target: EventTarget }) => {
    if (status && e.target instanceof Element && e.target.closest('a[href*="code="]'))
      void prefetchTree(queryClient, owner, repo, status).catch(() => null);
  };
  return (
    <SourceContext value={source}>
      <div onPointerOver={warmCode} onFocus={warmCode} className="flex min-w-0 flex-1">
        <App
          route={where}
          go={go}
          slots={slots}
          logins={logins}
          standing={standing}
          notice={notice}
          counting={counting}
          reportHref={useReportedHref}
          extras={{ digest: <DigestHooks owner={owner} repo={repo} /> }}
          {...(git ? { git } : {})}
        />
      </div>
    </SourceContext>
  );
}

function countsOf(status: GitStatus | undefined | null): WorkspaceSlots["counts"] {
  if (!status) return undefined;
  return {
    branches: { n: status.openBranches, noun: "open branches" },
    pulls: { n: status.openPulls, noun: "open pull requests" },
  };
}

const TEMPLATES = REPO_CARDS.map((kind) => ({
  kind,
  title: CARDS[kind].title,
  about: CARDS[kind].about,
}));

function repoChoices(owner: string, repo: string, people: number): CardChoice[] {
  const sizes: Record<(typeof REPO_CARDS)[number], { width: number; height: number }> = {
    "hall-of-fame": hallOfFameCardSize(people),
    "repo-compact": REPO_COMPACT_SIZE,
    "repo-stats": REPO_STATS_SIZE,
    "repo-faces": repoFacesCardSize(people),
    "repo-activity": REPO_ACTIVITY_SIZE,
  };
  const cards: CardChoice[] = TEMPLATES.map((t) => ({
    id: t.kind,
    title: t.title,
    about: t.about,
    url: `/api/cards/gh/${owner}/${repo}/${t.kind}`,
    ...sizes[t.kind],
    link: `/gh/${owner}/${repo}`,
    share: `The people who built ${owner}/${repo}.`,
    alt: `${owner}/${repo}: ${t.title.toLowerCase()} Card`,
  }));
  const badges: CardChoice[] = REPO_BADGES.map((kind) => ({
    id: kind,
    ...BADGE_TITLES[kind],
    url: `/api/cards/gh/${owner}/${repo}/${kind}`,
    width: badgeWidth({ ...notBuilt(kind), value: "00 days ago" }),
    height: BADGE_HEIGHT,
    link: `/gh/${owner}/${repo}`,
    share: `${owner}/${repo} on commitscape.`,
    alt: `${owner}/${repo}: ${notBuilt(kind).label}`,
    group: "Badges",
    svgOnly: true,
  }));
  return [...cards, ...badges];
}

function HallShare({
  owner,
  repo,
  people,
  label,
  variant,
  first = "hall-of-fame",
}: {
  owner: string;
  repo: string;
  people: number;
  label: string;
  variant: "primary" | "secondary";
  first?: string;
}) {
  const { origin } = Route.useLoaderData();
  const all = repoChoices(owner, repo, people);
  const choices = [...all.filter((c) => c.id === first), ...all.filter((c) => c.id !== first)];
  return (
    <ShareButton
      choices={choices}
      origin={origin}
      label={label}
      title={`Share ${owner}/${repo}'s Card`}
      variant={variant}
    />
  );
}

function NotFound({ lookup, owner, repo }: { lookup: Lookup; owner: string; repo: string }) {
  return (
    <Missing
      title={`Nothing at ${owner}/${repo}`}
      words={FAILURE_WORDS.not_found}
      note={
        lookup.access === "signed_out" ? (
          <>
            If it is a private repository of yours,{" "}
            <InlineLink onClick={() => void signIn(`/gh/${owner}/${repo}`)}>
              sign in with GitHub
            </InlineLink>{" "}
            to see it.
          </>
        ) : undefined
      }
    />
  );
}

function problemOf(
  lookup: Lookup,
  owner: string,
  repo: string,
  error: string | null,
  onRebuild?: () => void,
): Parameters<typeof Building>[0]["problem"] {
  if (error)
    return {
      kind: "error",
      title: "The Build could not be started",
      text: error,
      action: onRebuild ? { label: "Try again", onClick: onRebuild } : undefined,
    };
  if (lookup.status === "not_found")
    return {
      kind: "empty",
      title: "Nothing to read",
      text: FAILURE_WORDS.not_found,
      action:
        lookup.access === "signed_out"
          ? { label: "Sign in with GitHub", onClick: () => void signIn(`/gh/${owner}/${repo}`) }
          : undefined,
    };
  if (lookup.status === "private")
    return {
      kind: "empty",
      title: "A private repository",
      text: FAILURE_WORDS.private,
      action:
        lookup.access === "not_connected"
          ? { label: "Add it through the GitHub App", href: "/me" }
          : undefined,
    };
  const reason = lookup.build?.state === "failed" ? lookup.build.reason : null;
  if (reason)
    return {
      kind: reason === "paused" ? "empty" : "error",
      title: reason === "paused" ? "Builds are paused" : "The Build failed",
      text: FAILURE_WORDS[reason],
      action: onRebuild ? { label: "Build it again", onClick: onRebuild } : undefined,
    };
  return null;
}
