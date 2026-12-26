import {
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  notFound,
  redirect,
  useNavigate,
  useRouteContext,
  useRouterState,
} from "@tanstack/react-router";
import {
  Button,
  Frame as FrameShell,
  GitHubMark,
  IconButton,
  Notice,
  PageBar,
  readAgo,
  useNotify,
  useNow,
  useSiteParts,
  type FrameNav,
} from "@commitscape/ui/ds";
import { SearchMd } from "@untitledui/icons";
import { BuildBar, NoRepository, reasonOf } from "@commitscape/ui/arriving";
import {
  FAILURE_WORDS,
  parseGitHub,
  PRODUCT,
  TOP_MAX,
  type BuildProgress,
  type BuildStep,
  type GitStatus,
  type Lookup,
} from "@commitscape/data";
import {
  App,
  askAhead,
  asksWhole,
  boardAboutQuery,
  boardQuery,
  branchesQuery,
  copyText,
  depsNeeds,
  firstBoardQuery,
  forkPullsQuery,
  GIT_SCREENS,
  grouped,
  headerQuery,
  historyDays,
  insightQuery,
  lastSeen,
  listQuery,
  pairsQuery,
  paramsOf,
  folderRequests,
  otherRequests,
  primaryRequest,
  pullStatsAskOf,
  pullTableAskOf,
  PULLS_A_PAGE,
  queryOf,
  recentDays,
  screensOf,
  statsQuery,
  chosenOpen,
  loadRoute,
  ScreenColumn,
  ScreenSkeleton,
  SourceContext,
  TITLES,
  toRoute,
  toSearch,
  usualWaitsQuery,
  waitsQuery,
  warmCommits,
  WHOLE,
  Workspace,
  type Asked,
  type GitSource,
  type Route as Where,
  type BuildState,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { startBuild } from "#/functions/repos";
import {
  buildProgressQuery,
  dashboardQuery,
  gitStatusQuery,
  lookupQuery,
  mySettingsQuery,
  reportHeadQuery,
  running,
} from "#/lib/queries";
import { useReportedHref } from "#/lib/reported";
import { screenFiles } from "#/lib/takeover";
import { drawnGit, prefetchTree, siteGit, treeUrl, warmCode, warmReviews } from "#/lib/git-source";
import { DigestHooks } from "#/components/DigestHooks";
import { PullConversation } from "#/components/PullConversation";
import { siteSource } from "#/lib/source";
import { signIn } from "#/lib/auth-client";
import { useRemember } from "#/lib/recent";
import { Building } from "#/components/Building";
import { leftOf } from "#/lib/build";
import { useOpenSearch } from "#/components/Frame";
import { closeRepositories } from "#/lib/repositories";
import { ShareCopy } from "#/components/ShareCopy";
import { shareCard } from "#/lib/share-card";
import { soon } from "#/lib/soon";

const ANSWERS_WAIT = 150;

/** A Report's search, with the old name the reader came by when the repository has another one now; the next step in the Report leaves it behind. */
function withOldName(
  search: Record<string, unknown>,
): ReturnType<typeof toSearch> & { was?: string } {
  const was = typeof search.was === "string" && parseGitHub(search.was) ? search.was : null;
  return { ...toSearch(search), ...(was ? { was } : {}) };
}

export const Route = createFileRoute("/gh/$owner/$repo")({
  staticData: { frame: "workspace" },
  validateSearch: (search: Record<string, unknown>) => withOldName(search),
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
    reviewer: search.reviewer,
    tab: search.tab,
    sha: search.sha,
    peek: search.peek,
    kind: search.kind,
    scope: search.scope,
    who: search.who,
    since: search.since,
    until: search.until,
    weekday: search.weekday,
    hour: search.hour,
    merges: search.merges,
    branches: search.branches,
    family: search.family,
    under: search.under,
    tag: search.tag,
    base: search.base,
    was: search.was,
  }),
  loader: async ({ params, context, deps }) => {
    const drawn = loadRoute(toRoute(deps)).catch(() => null);
    const lookup = await context.queryClient.ensureQueryData(
      lookupQuery(params.owner, params.repo),
    );
    if (lookup.id !== `${params.owner}/${params.repo}`.toLowerCase())
      throw redirect({
        to: "/gh/$owner/$repo",
        params: { owner: lookup.owner, repo: lookup.name },
        search: (prev) => withOldName({ ...prev, was: `${params.owner}/${params.repo}` }),
        replace: true,
      });
    if (lookup.status === "not_found" && !lookup.facts) throw notFound();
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
          search: (prev) => withOldName({ ...prev, window: chosen.window ?? undefined }),
          replace: true,
        });
    }
    if (lookup.report)
      await warm(
        context.queryClient,
        params.owner,
        params.repo,
        lookup.report.at,
        deps,
        context.user?.login ?? null,
      );
    const old = deps.was ? parseGitHub(deps.was) : null;
    const same =
      old &&
      (await context.queryClient
        .ensureQueryData(lookupQuery(old.owner, old.name))
        .catch(() => null));
    await drawn;
    const ahead =
      import.meta.env.SSR && lookup.report
        ? fetchedAfter(context.queryClient, params.owner, params.repo, lookup.report.at, deps)
        : [];
    return {
      ahead,
      drawn: !!lookup.report,
      was:
        old && same?.id === lookup.id && `${old.owner}/${old.name}`.toLowerCase() !== lookup.id
          ? `${old.owner}/${old.name}`
          : null,
      name: `${lookup.owner}/${lookup.name}`,
      description: lookup.facts?.description ?? null,
      card: !!lookup.report && lookup.access === "public",
      origin: context.origin ?? "",
      screen: toRoute(deps).screen,
    };
  },
  head: ({ loaderData, params, match }) => {
    const name = loaderData?.name ?? `${params.owner}/${params.repo}`;
    const title =
      loaderData && loaderData.screen !== "overview"
        ? `${TITLES[loaderData.screen]} · ${name} · ${PRODUCT}`
        : `${name} on ${PRODUCT}`;
    const words = loaderData?.description || "Who built it, and how each of them stands.";
    const code =
      import.meta.env.SSR && loaderData?.drawn ? screenFiles(toRoute(match.search)) : [];
    return {
      links: [
        ...code.map((href) => ({
          rel: "modulepreload",
          href,
          fetchPriority: "low" as const,
        })),
        ...(loaderData?.ahead ?? []).map((href) => ({
          rel: "preload",
          as: "fetch",
          href,
          crossOrigin: "anonymous" as const,
          fetchPriority: "low" as const,
        })),
      ],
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
                content: `${loaderData.origin}/api/cards/gh/${params.owner}/${params.repo}/${shareCard(`screen=${loaderData.screen}`).file}`,
              },
            ]
          : []),
      ],
    };
  },
  component: Repository,
  notFoundComponent: Missing,
  pendingComponent: RepositoryPending,
  pendingMs: Infinity,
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
    | "draft"
    | "reviewer"
    | "tab"
    | "sha"
    | "peek"
    | "kind"
    | "scope"
    | "merges"
    | "branches"
    | "family"
    | "under"
    | "tag"
    | "base",
    string | undefined
  > &
    Record<
      | "pr"
      | "page"
      | "per"
      | "from"
      | "to"
      | "person"
      | "id"
      | "who"
      | "since"
      | "until"
      | "weekday"
      | "hour",
      number | undefined
    >
>;

/** What the screen an address asks for reads once the browser has drawn it, for the page to name so it is fetched with the page. */
function fetchedAfter(
  queryClient: ReturnType<typeof useQueryClient>,
  owner: string,
  repo: string,
  at: number,
  deps: Deps,
): string[] {
  const { screen } = toRoute(deps);
  if (screen === "universe") {
    const head = queryClient.getQueryData(reportHeadQuery(owner, repo, at).queryKey);
    const atlas = head && siteSource(owner, repo, head.at, head.meta, head.ranges).atlas;
    return atlas ? [`${atlas}&part=map`, `${atlas}&part=names`] : [];
  }
  const folder = !deps.code || deps.code === "/" || deps.code.endsWith("/");
  if ((screen === "code" && folder) || screen === "deps") {
    const status = queryClient.getQueryData(gitStatusQuery(owner, repo, at).queryKey);
    return status ? [treeUrl(owner, repo, status.builtAt)] : [];
  }
  return [];
}

async function warm(
  queryClient: ReturnType<typeof useQueryClient>,
  owner: string,
  repo: string,
  at: number,
  deps: Deps,
  viewer: string | null,
): Promise<void> {
  const [status, head] = await Promise.all([
    queryClient.ensureQueryData(gitStatusQuery(owner, repo, at)).catch(() => null),
    queryClient.ensureQueryData(reportHeadQuery(owner, repo, at)).catch(() => null),
  ]);
  const route = toRoute(deps);
  const early = status ? beside(queryClient, owner, repo, status, route, head, deps) : null;
  early?.catch(() => undefined);
  if (head) {
    const source = siteSource(owner, repo, head.at, head.meta, head.ranges);
    const first: Asked[] = [[recentDays, WHOLE]];
    if (route.screen === "overview")
      first.push([historyDays, WHOLE], [depsNeeds, {}], ["/api/outline", {}], ["/api/ages", {}]);
    const asking = Promise.all(first.map((asked) => askAhead(queryClient, source, asked)));
    if (typeof window === "undefined") await asking;
    const asked = primaryRequest(route, paramsOf(route, head.meta));
    const answers = Promise.all(
      [...(asked ? [asked] : []), ...otherRequests(route, paramsOf(route, head.meta))].map((one) =>
        askAhead(queryClient, source, one),
      ),
    );
    if (typeof window === "undefined") await soon(answers, ANSWERS_WAIT);
    const reader =
      viewer === null
        ? null
        : (head.logins.find(([, name]) => name.toLowerCase() === viewer.toLowerCase())?.[0] ??
          null);
    await Promise.all(
      folderRequests(route, paramsOf(route, head.meta), reader).map((asked) =>
        askAhead(queryClient, source, asked),
      ),
    );
    if (route.screen === "releases" && route.tag === undefined)
      await askAhead(queryClient, source, ["/api/waiting", { window: "1y" }]);
  }
  if (head && route.screen === "commits") {
    const commits = warmCommits(
      queryClient,
      siteSource(owner, repo, head.at, head.meta, head.ranges),
      route,
      status ? siteGit(owner, repo, status, () => null) : null,
    ).catch(() => null);
    if (typeof window === "undefined") await commits;
  }
  if (!status) return;
  await early;
  const git = drawnGit(owner, repo, status);
  if (deps.screen === "branches" && head) {
    const source = siteSource(owner, repo, head.at, head.meta, head.ranges);
    await Promise.all([
      queryClient.prefetchQuery(branchesQuery(git)),
      askAhead(queryClient, source, [lastSeen, { window: "all", top: TOP_MAX }]),
      queryClient.prefetchQuery(forkPullsQuery(git)),
    ]);
  }
  if (deps.screen === "code" && typeof window !== "undefined")
    void prefetchTree(queryClient, owner, repo, status).catch(() => null);
  if (deps.code && deps.code !== "/" && !deps.code.endsWith("/")) {
    const code = warmCode(queryClient, owner, repo, status, deps.code).catch(() => null);
    if (typeof window === "undefined") await code;
  }
}

async function beside(
  queryClient: ReturnType<typeof useQueryClient>,
  owner: string,
  repo: string,
  status: GitStatus,
  route: Where,
  head: { meta: Parameters<typeof paramsOf>[1] } | null,
  deps: Deps,
): Promise<void> {
  const git = drawnGit(owner, repo, status);
  if (route.screen === "people" && head)
    await warmReviews(queryClient, owner, repo, status, paramsOf(route, head.meta));
  if (route.screen === "overview") {
    const ask = pullStatsAskOf(route, head?.meta.window);
    const numbers = Promise.all([
      queryClient.prefetchQuery(statsQuery(git, ask)),
      queryClient.prefetchQuery(usualWaitsQuery(git, ask)),
    ]);
    if (typeof window === "undefined") await numbers;
  }
  if (deps.screen === "pulls") {
    const work = warmPulls(queryClient, git, toRoute(deps), head?.meta.window);
    await work.catch(() => null);
  }
}

async function warmPulls(
  queryClient: ReturnType<typeof useQueryClient>,
  git: GitSource,
  route: Where,
  reported: string | undefined,
): Promise<void> {
  const drawing = typeof window === "undefined";
  const year = { window: "1y" } as const;
  const beside = async (...asks: Promise<unknown>[]) => {
    const asked = Promise.allSettled(asks);
    if (drawing) await asked;
  };
  const panel = (chosen: number | null | undefined) =>
    chosen === null || chosen === undefined
      ? undefined
      : beside(
          queryClient.ensureQueryData(usualWaitsQuery(git, year)),
          queryClient.ensureQueryData(insightQuery(git, chosen)),
        );
  const number = route.pr;
  if (number !== undefined) {
    const rest = beside(
      queryClient.ensureQueryData(boardAboutQuery(git, number)),
      queryClient.ensureQueryData(usualWaitsQuery(git, year)),
      queryClient.ensureQueryData(insightQuery(git, number)),
    );
    const { author } = await queryClient.ensureQueryData(headerQuery(git, number));
    if (author) await beside(queryClient.ensureQueryData(pairsQuery(git, year, author)));
    await rest;
    return;
  }
  const counts = queryClient.ensureQueryData(boardAboutQuery(git));
  if (route.tab === "time") {
    const waits = await queryClient.ensureQueryData(
      waitsQuery(git, pullStatsAskOf(route, reported)),
    );
    const late = waits.late.longest.map((p) => p.number);
    await Promise.all([counts, queryClient.ensureQueryData(boardAboutQuery(git, ...late))]);
    return;
  }
  if (route.state === "merged" || route.state === "closed" || route.state === "all") {
    const ask = pullTableAskOf({ ...route, per: route.per ?? PULLS_A_PAGE }, reported);
    const [, list] = await Promise.all([counts, queryClient.ensureQueryData(listQuery(git, ask))]);
    await panel(route.id === 0 ? null : (route.id ?? list.rows[0]?.number));
    return;
  }
  const whole = asksWhole(route);
  const first =
    drawing && !whole && !route.id
      ? await queryClient.ensureQueryData(firstBoardQuery(git))
      : queryClient.getQueryData(firstBoardQuery(git).queryKey);
  const board = first && !whole ? first.board : await queryClient.ensureQueryData(boardQuery(git));
  await Promise.all([counts, panel(chosenOpen(board, route))]);
}

const github = (owner: string, repo: string) => `https://github.com/${owner}/${repo}`;

function GitHubButton({ owner, repo }: { owner: string; repo: string }) {
  return (
    <IconButton
      icon={GitHubMark}
      label="Open on GitHub"
      href={github(owner, repo)}
      target="_blank"
      rel="noopener noreferrer"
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
    const left = leftOf(progress);
    return {
      state: queued ? "queued" : "running",
      title: lookup.report ? "Building a newer Report" : "Being read",
      progress: queued ? 0 : (progress?.percent ?? null),
      detail: lookup.report
        ? [left ? `${left} left` : doing, lookup.facts?.defaultBranch].filter(Boolean).join(" · ")
        : undefined,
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
      title: "Read",
      at: lookup.report.at,
      detail: lookup.facts?.defaultBranch ?? undefined,
      onRebuild,
    };
  return null;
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
  const readAt = useDeferredValue(lookup.report?.at ?? 0);
  const busy = running(lookup);
  const failedFirst = !lookup.report && lookup.build?.state === "failed";
  const progress = useQuery({
    ...buildProgressQuery(owner, repo, lookup.build?.id ?? ""),
    enabled: !!lookup.build && (busy || failedFirst),
  });
  useReadToast(lookup, busy, progress.data);
  const slots = slotsOf(
    lookup,
    buildOf(lookup, busy, progress.data, lookup.canBuild ? () => build.mutate() : undefined),
  );

  if (lookup.status === "not_found" && !lookup.facts)
    return <NotFound lookup={lookup} owner={owner} repo={repo} />;
  if (lookup.report)
    return (
      <Suspense
        fallback={
          <ReportSkeleton owner={owner} repo={repo} at={readAt || lookup.report.at} slots={slots} />
        }
      >
        <Report
          lookup={lookup}
          owner={owner}
          repo={repo}
          at={readAt || lookup.report.at}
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
      slots={{ ...slots, actions: undefined }}
      route={where}
      screens={screensOf(true)}
      weeks={null}
    >
      <ScreenColumn>
        <Building
          lookup={lookup}
          progress={progress.data ?? undefined}
          problem={problemOf(
            lookup,
            owner,
            repo,
            build.error ? reasonOf(build.error) : null,
            lookup.canBuild ? () => build.mutate() : undefined,
          )}
        />
      </ScreenColumn>
    </Workspace>
  );
}

/** Says that a repository read for the first time is ready, when that happens while its page is open. */
function useReadToast(lookup: Lookup, busy: boolean, progress: BuildProgress | null | undefined) {
  const notify = useNotify();
  const waiting = useRef(false);
  useEffect(() => {
    if (!lookup.report && busy) waiting.current = true;
    else if (lookup.report && !busy && waiting.current) {
      waiting.current = false;
      const found = progress?.steps.find((s) => s.id === "history")?.found;
      const size =
        found?.commits !== undefined && found.people !== undefined
          ? `: ${grouped(found.commits)} commits by ${grouped(found.people)} ${found.people === 1 ? "person" : "people"}`
          : "";
      notify({ text: `${lookup.name} is read${size}` });
    }
  }, [lookup.report, lookup.name, busy, progress, notify]);
}

/** Above the Overview of a first Build's Report that is still counting its lines: the Build step by step. */
function FirstBuild({ progress }: { progress: BuildProgress | null | undefined }) {
  return <BuildBar progress={progress} left={leftOf(progress)} />;
}

/** Above the Overview while a newer Report is built: what is on screen is the one before, and the steps of the new one on asking. */
function ReadAgain({ progress, at }: { progress: BuildProgress | null | undefined; at: number }) {
  const [shown, setShown] = useState(false);
  const now = useNow();
  return (
    <div className="-mx-4 sm:-mx-9">
      <Notice
        kind="reading"
        action={{
          label: shown ? "Hide the steps" : "See the steps",
          onClick: () => setShown((s) => !s),
        }}
      >
        Reading the new commits. Until then this is what was read {readAgo(now, at)}, complete.
      </Notice>
      {shown && <BuildBar progress={progress} left={leftOf(progress)} />}
    </div>
  );
}

/** Says that the repository has another name now to who came by its old one. */
function Renamed({ was, lookup }: { was: string; lookup: Lookup }) {
  const notify = useNotify();
  const name = `${lookup.owner}/${lookup.name}`;
  return (
    <div className="-mx-4 sm:-mx-sheet-pad">
      <Notice
        kind="renamed"
        wrap
        action={{
          label: "Copy the new address",
          onClick: () =>
            void copyText(`${window.location.origin}/gh/${name}`)
              .then(() => notify({ text: "Address copied" }))
              .catch(() => notify({ kind: "failed", text: "Could not copy here." })),
        }}
      >
        {was} is {name} now. Old links, Cards and pins go on working.
      </Notice>
    </div>
  );
}

function Missing() {
  const { owner, repo } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(lookupQuery(owner, repo));
  return <NotFound lookup={lookup} owner={owner} repo={repo} />;
}

function RepositoryPending() {
  const { owner, repo } = Route.useParams();
  const where = toRoute(Route.useSearch());
  const { data: lookup } = useQuery({ ...lookupQuery(owner, repo), enabled: false });
  const slots: WorkspaceSlots = lookup
    ? slotsOf(lookup, null)
    : {
        label: `${owner}/${repo}`,
        owner,
        name: repo,
        link: (r) => `/gh/${owner}/${repo}${queryOf(r)}`,
      };
  return (
    <Workspace slots={slots} route={where} screens={screensOf(true)}>
      <div aria-busy="true" aria-label="Loading">
        <ScreenColumn wide={where.screen === "universe"}>
          <ScreenSkeleton route={where} />
        </ScreenColumn>
      </div>
    </Workspace>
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
  const { data: git } = useQuery(gitStatusQuery(owner, repo, at));
  return (
    <Workspace slots={slots} route={where} screens={screensOf(!!git)}>
      <div aria-busy="true" aria-label="Loading the Report">
        <ScreenColumn wide={where.screen === "universe"}>
          <ScreenSkeleton route={where} />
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
        ? siteGit(owner, repo, status, (number, part) => (
            <PullConversation owner={owner} repo={repo} number={number} part={part} />
          ))
        : null,
    [owner, repo, status],
  );
  const where =
    git || !GIT_SCREENS.includes(asked.screen) ? asked : { ...asked, screen: "overview" as const };
  const navigate = useNavigate({ from: Route.fullPath });
  const arriving = useRouterState({
    select: (s) =>
      s.location.pathname.toLowerCase() === `/gh/${owner}/${repo}`.toLowerCase()
        ? toRoute(s.location.search).screen
        : null,
  });
  const { card, was } = Route.useLoaderData();
  const { data: head } = useSuspenseQuery(reportHeadQuery(owner, repo, at));
  const source = useMemo(
    () => siteSource(owner, repo, head.at, head.meta, head.ranges),
    [owner, repo, head.at, head.meta, head.ranges],
  );
  const logins = useMemo(() => new Map(head.logins), [head.logins]);
  const go = useCallback(
    (change: Partial<Where>, replace = false) =>
      void navigate({
        search: (prev) => toSearch({ ...prev, ...change }),
        replace,
        resetScroll: false,
      }),
    [navigate],
  );
  const link = useCallback(
    (to: Where) => `/gh/${lookup.owner}/${lookup.name}${queryOf(to)}`,
    [lookup.owner, lookup.name],
  );
  const share =
    !counting && (card || head.private) ? (
      <ShareCopy
        ask={{ kind: "report", owner: lookup.owner, repo: lookup.name }}
        private={head.private ? { owner: lookup.owner, name: lookup.name } : undefined}
      />
    ) : undefined;
  const actions = (
    <>
      {where.screen !== "universe" && <GitHubButton owner={lookup.owner} repo={lookup.name} />}
      <Button href={`/compare?repos=${encodeURIComponent(`${lookup.owner}/${lookup.name}`)}`}>
        Compare
      </Button>
      {share}
    </>
  );
  const { user } = useRouteContext({ from: "__root__" });
  const slots: WorkspaceSlots = {
    ...base,
    link,
    actions,
    share,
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
          arriving={arriving}
          go={go}
          slots={slots}
          logins={logins}
          notice={
            was ? (
              <>
                <Renamed was={was} lookup={lookup} />
                {notice}
              </>
            ) : (
              notice
            )
          }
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

function openedWords(at: number, now: number): string {
  const days = Math.floor((now - at) / 86_400);
  if (days < 1) return "You opened it today";
  if (days === 1) return "You opened it yesterday";
  return `You opened it ${days} days ago`;
}

function NotFound({ lookup, owner, repo }: { lookup: Lookup; owner: string; repo: string }) {
  const site = useSiteParts();
  const openSearch = useOpenSearch();
  const signedOut = lookup.access === "signed_out";
  const now = useNow();
  const { data } = useQuery({ ...dashboardQuery(), enabled: !signedOut });
  const address = `${owner}/${repo}`;
  const close = closeRepositories(data?.repositories ?? [], owner, repo).map((r) => ({
    href: `/gh/${r.owner}/${r.name}`,
    name: `${r.owner}/${r.name}`,
    words:
      [r.description, r.viewedAt === null ? null : openedWords(r.viewedAt, now)]
        .filter(Boolean)
        .join(". ") || (r.private ? "Private repository" : "Public repository"),
  }));
  const nav: FrameNav = {
    ...site,
    groups: site.others,
    others: [],
    place: address,
    page: "Not found",
  };
  return (
    <FrameShell nav={nav}>
      <PageBar
        title={address}
        actions={
          <Button icon={SearchMd} onClick={openSearch} className="max-sm:hidden">
            Look for another
          </Button>
        }
      />
      <NoRepository
        address={address}
        owner={owner}
        close={close}
        install={data?.install ?? "/me#repositories"}
        {...(signedOut ? { onSignIn: () => void signIn(`/gh/${address}`) } : {})}
      />
    </FrameShell>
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
          ? {
              label: `Install the App on ${owner}`,
              href: `/api/install?back=${encodeURIComponent(`/gh/${owner}/${repo}`)}`,
            }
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
