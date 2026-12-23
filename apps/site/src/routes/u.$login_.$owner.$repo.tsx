import { useMemo, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate, useRouteContext } from "@tanstack/react-router";
import { FAILURE_WORDS, PRODUCT, type Lookup } from "@commitscape/data";
import {
  App,
  dataQuery,
  date,
  hallOfFameCardSize,
  paramsOf,
  queryOf,
  SourceContext,
  STANDING_CARD_SIZE,
  toRoute,
  toSearch,
  type Route as Where,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { Button } from "@commitscape/ui/ds";
import { getReportHead, startBuild } from "#/functions/repos";
import { PullConversation } from "#/components/PullConversation";
import { ShareButton } from "#/components/ShareDialog";
import { YouSpace } from "#/components/YouSpace";
import { siteGit } from "#/lib/git-source";
import {
  gitStatusQuery,
  lookupQuery,
  profileLookupQuery,
  reportHeadQuery,
  running,
} from "#/lib/queries";
import { useReportedHref } from "#/lib/reported";
import { siteSource } from "#/lib/source";

export const Route = createFileRoute("/u/$login_/$owner/$repo")({
  staticData: { frame: "workspace" },
  validateSearch: (search: Record<string, unknown>) => toSearch(search),
  loaderDeps: ({ search }) => ({ window: search.window, from: search.from, to: search.to }),
  loader: async ({ params, context, deps }) => {
    const [lookup, repo] = await Promise.all([
      context.queryClient.ensureQueryData(profileLookupQuery(params.login)),
      context.queryClient.ensureQueryData(lookupQuery(params.owner, params.repo)).catch(() => null),
    ]);
    if (repo && repo.id !== `${params.owner}/${params.repo}`.toLowerCase()) {
      throw redirect({
        to: "/u/$login/$owner/$repo",
        params: { login: params.login, owner: repo.owner, repo: repo.name },
        replace: true,
      });
    }
    if (repo?.report) {
      const at = repo.report.at;
      const [head] = await Promise.all([
        context.queryClient
          .ensureQueryData(reportHeadQuery(params.owner, params.repo, at))
          .catch(() => null),
        context.queryClient
          .ensureQueryData(gitStatusQuery(params.owner, params.repo, at))
          .catch(() => null),
      ]);
      const id = head && personIn(head.logins, params.login);
      if (head && id !== undefined && id !== null)
        void context.queryClient.prefetchQuery(
          dataQuery(
            siteSource(params.owner, params.repo, head.at, head.meta, head.ranges),
            "/api/person/parts",
            { ...paramsOf(toRoute(deps), head.meta), id },
          ),
        );
    }
    return { lookup, origin: context.origin ?? "" };
  },
  head: ({ loaderData, params }) => {
    const identity =
      loaderData?.lookup && "identity" in loaderData.lookup
        ? loaderData.lookup.identity
        : undefined;
    const title = `${identity?.name ?? params.login} in ${params.owner}/${params.repo} · ${PRODUCT}`;
    return {
      meta: [
        { title },
        { property: "og:title", content: title },
        {
          property: "og:url",
          content: `${loaderData?.origin ?? ""}/u/${params.login}/${params.owner}/${params.repo}`,
        },
        {
          property: "og:image",
          content: `${loaderData?.origin ?? ""}/api/cards/u/${params.login}/${params.owner}/${params.repo}/standing.png`,
        },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: PersonInRepository,
});

const personIn = (logins: [number, string][], login: string): number | undefined =>
  logins.find(([, l]) => l.toLowerCase() === login.toLowerCase())?.[0];

type Asked = { login: string; owner: string; repo: string; name: string };

/** A page that has no person to draw: what is wrong and where to go instead. */
function Instead({
  title,
  note,
  action,
}: {
  title: string;
  note: string;
  action?: { label: string; href?: string; onClick?: () => void; busy?: boolean };
}) {
  return (
    <YouSpace title="Person">
      <div className="flex flex-col items-start gap-4 px-6 py-10 max-sm:px-4">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-primary">{title}</h2>
          <p className="type-body-14 text-secondary">{note}</p>
        </div>
        {action && (
          <Button href={action.href} onClick={action.onClick} loading={action.busy}>
            {action.label}
          </Button>
        )}
      </div>
    </YouSpace>
  );
}

function PersonInRepository() {
  const { login, owner, repo } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  if (lookup.status !== "ok")
    return (
      <Instead
        title={lookup.status === "hidden" ? "Nothing to show here" : `No one called @${login}`}
        note={
          lookup.status === "hidden"
            ? "This person has chosen to stay out of comparisons."
            : "GitHub has no person by that name."
        }
        action={{ label: `${owner}/${repo}`, href: `/gh/${owner}/${repo}` }}
      />
    );
  return (
    <Found
      login={lookup.identity.login}
      owner={owner}
      repo={repo}
      name={lookup.identity.name ?? lookup.identity.login}
    />
  );
}

function Found(where: Asked) {
  const { data: found } = useSuspenseQuery(lookupQuery(where.owner, where.repo));
  return found.report ? (
    <InRepository {...where} lookup={found} at={found.report.at} />
  ) : (
    <NotRead {...where} found={found} />
  );
}

function NotRead({ found, ...where }: Asked & { found: Lookup }) {
  const { owner, repo, name, login } = where;
  const queryClient = useQueryClient();
  const build = useMutation({
    mutationFn: () => startBuild({ data: { owner, repo } }),
    onSuccess: (next) => queryClient.setQueryData(lookupQuery(owner, repo).queryKey, next),
  });
  const full = `${owner}/${repo}`;
  const profile = { label: `${name}’s Profile`, href: `/u/${login}` };
  if (found.status === "not_found")
    return (
      <Instead
        title={`GitHub shows no repository called ${full}`}
        note={`${FAILURE_WORDS.not_found} There is nothing of ${name}’s to show in it.`}
        action={profile}
      />
    );
  if (found.status === "private")
    return <Instead title={`${full} is private`} note={FAILURE_WORDS.private} action={profile} />;
  if (running(found))
    return (
      <Instead
        title={`Reading ${full}`}
        note={`${name}’s part in it shows here by itself when it is done; you can leave this page open.`}
        action={{ label: "Watch it on the repository page", href: `/gh/${owner}/${repo}` }}
      />
    );
  if (build.error) return <Instead title="The Build could not start" note={build.error.message} />;
  const failed = found.build?.state === "failed" && found.build.reason ? found.build.reason : null;
  return (
    <Instead
      title={`${PRODUCT} has not read ${full} yet`}
      note={
        failed && !found.canBuild
          ? FAILURE_WORDS[failed]
          : `Once its history is read, ${name}’s part in it shows here. Most repositories take under a minute.`
      }
      action={
        found.canBuild
          ? { label: `Read ${full}`, onClick: () => build.mutate(), busy: build.isPending }
          : profile
      }
    />
  );
}

function InRepository({
  lookup,
  at,
  login,
  owner,
  repo,
  name,
}: Asked & { lookup: Lookup; at: number }) {
  const { data: head } = useSuspenseQuery(reportHeadQuery(owner, repo, at));
  const id = personIn(head.logins, login);
  if (id === undefined)
    return (
      <Instead
        title={`${name} has nothing here that ${PRODUCT} has read`}
        note={`Read ${date(at)}. Commits are tied to @${login} through the email GitHub knows for them; ones made under another email show under that name in the repository’s people.`}
        action={{ label: "Its people", href: `/gh/${owner}/${repo}?screen=people` }}
      />
    );
  return (
    <Workspace
      lookup={lookup}
      at={at}
      login={login}
      owner={owner}
      repo={repo}
      name={name}
      id={id}
      head={head}
    />
  );
}

function Workspace({
  lookup,
  at,
  login,
  owner,
  repo,
  name,
  id,
  head,
}: Asked & {
  lookup: Lookup;
  at: number;
  id: number;
  head: Awaited<ReturnType<typeof getReportHead>>;
}) {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { origin } = Route.useLoaderData();
  const { user } = useRouteContext({ from: "__root__" });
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
  const source = useMemo(
    () => siteSource(owner, repo, head.at, head.meta, head.ranges),
    [owner, repo, head.at, head.meta, head.ranges],
  );
  const logins = useMemo(() => new Map(head.logins), [head.logins]);
  const route: Where = { ...toRoute(search), screen: "people", id };
  const go = (change: Partial<Where>, replace = false) => {
    const next = { ...route, ...change };
    if (next.screen === "people" && next.id === id && !next.file && !next.sha) {
      const { screen: _, id: __, ...kept } = toSearch(next);
      void navigate({
        to: "/u/$login/$owner/$repo",
        params: { login, owner, repo },
        search: kept,
        replace,
        resetScroll: false,
      });
      return;
    }
    void navigate({
      to: "/gh/$owner/$repo",
      params: { owner, repo },
      search: toSearch(next),
      replace,
    });
  };
  const share: ReactNode = !head.private && (
    <ShareButton
      origin={origin}
      title="Share what they did here"
      choices={[
        {
          id: "standing",
          title: "Standing",
          about: "Their place in each view.",
          url: `/api/cards/u/${login}/${owner}/${repo}/standing`,
          ...STANDING_CARD_SIZE,
          link: `/u/${login}/${owner}/${repo}`,
          share: `My part in ${owner}/${repo}.`,
          alt: `${name} in ${owner}/${repo}`,
        },
        {
          id: "hall",
          title: "Hall of fame",
          about: "The repository’s people.",
          url: `/api/cards/gh/${owner}/${repo}/hall-of-fame`,
          ...hallOfFameCardSize(head.logins.length),
          link: `/gh/${owner}/${repo}`,
          share: `The people who built ${owner}/${repo}.`,
          alt: `The people who built ${owner}/${repo}`,
        },
      ]}
    />
  );
  const slots: WorkspaceSlots = {
    label: `${lookup.owner}/${lookup.name}`,
    owner: lookup.owner,
    name: lookup.name,
    viewer: user?.login ?? null,
    head: status?.head ?? null,
    build: { state: "built", title: `Read ${date(at)}` },
    actions: share,
    link: (r) => `/gh/${lookup.owner}/${lookup.name}${queryOf(r)}`,
  };
  return (
    <SourceContext value={source}>
      <App
        route={route}
        go={go}
        slots={slots}
        logins={logins}
        counting={!lookup.report?.lines}
        reportHref={useReportedHref}
        {...(git ? { git } : {})}
      />
    </SourceContext>
  );
}
