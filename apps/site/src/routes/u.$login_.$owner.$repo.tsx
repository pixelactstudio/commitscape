import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, BookMarked, Play, Trophy, UserRound } from "lucide-react";
import {
  FAILURE_WORDS,
  PRODUCT,
  STATUS_WORDS,
  VIEWS,
  type Lookup,
  type StandingRow,
  type Standings,
  type View,
} from "@commitscape/data";
import {
  compact,
  date,
  grouped,
  hallOfFameCardSize,
  many,
  Leaderboard,
  placesFor,
  STANDING_CARD_SIZE,
  topLine,
  viewsOf,
} from "@commitscape/ui";
import {
  Avatar,
  Button,
  Columns,
  Meter,
  PersonCell,
  Rows,
  SecHead,
  Section,
  SectionState,
  Signed,
  Skel,
  SkelRows,
  Tr,
} from "@commitscape/ui/sheet";
import { startBuild } from "#/functions/repos";
import { Section as Part } from "#/components/Boundary";
import { ShareButton } from "#/components/ShareDialog";
import { YouSpace } from "#/components/YouSpace";
import { lookupQuery, profileLookupQuery, running, standingsQuery } from "#/lib/queries";

export const Route = createFileRoute("/u/$login_/$owner/$repo")({
  staticData: { frame: "you" },
  loader: async ({ params, context }) => {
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

type Where = { login: string; owner: string; repo: string; name: string };

function PersonInRepository() {
  const { login, owner, repo } = Route.useParams();
  const { data: lookup } = useSuspenseQuery(profileLookupQuery(login));
  if (lookup.status !== "ok")
    return (
      <YouSpace title="Standing">
        <Section last>
          <SectionState
            title={lookup.status === "hidden" ? "No Standing here" : `No one called @${login}`}
            text={
              lookup.status === "hidden"
                ? "This person has chosen to stay out of comparisons."
                : "GitHub has no person by that name."
            }
            action={{ label: `${owner}/${repo}`, href: `/gh/${owner}/${repo}` }}
            minHeight={360}
          />
        </Section>
      </YouSpace>
    );
  const where = {
    login: lookup.identity.login,
    owner,
    repo,
    name: lookup.identity.name ?? lookup.identity.login,
  };
  return (
    <YouSpace
      title="Standing"
      actions={
        <>
          <Part quiet fallback={null}>
            <Share {...where} />
          </Part>
          <Button icon={BookMarked} href={`/gh/${owner}/${repo}`}>
            Repository
          </Button>
        </>
      }
    >
      <Section className="lg:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar login={where.login} name={where.name} size={56} />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 t-display text-ink [overflow-wrap:anywhere]">
              <a href={`/u/${where.login}`} className="text-ink no-underline hover:underline">
                {where.name}
              </a>
              <span className="font-normal text-ink-3"> in </span>
              <a href={`/gh/${owner}/${repo}`} className="text-ink no-underline hover:underline">
                <span className="font-normal text-ink-3">{owner} / </span>
                {repo}
              </a>
            </h2>
            <Part quiet fallback={<Skel w={260} h={14} />}>
              <Headline {...where} />
            </Part>
          </div>
        </div>
      </Section>
      <Part fallback={<Loading />}>
        <Standing {...where} />
      </Part>
    </YouSpace>
  );
}

function Loading() {
  return (
    <Section last className="lg:flex-col!">
      <SkelRows n={2} avatar={false} />
      <SkelRows n={6} />
    </Section>
  );
}

function useRepository(owner: string, repo: string): Lookup {
  return useSuspenseQuery(lookupQuery(owner, repo)).data;
}

function Headline(where: Where) {
  const found = useRepository(where.owner, where.repo);
  if (found.report) return <Place {...where} />;
  if (running(found)) return <span className="t-body text-ink-2">Reading its history now.</span>;
  if (found.status !== "ok") return null;
  return <span className="t-body text-ink-3">Not read by {PRODUCT} yet.</span>;
}

function Place({ login, owner, repo }: Where) {
  const { data: standings } = useSuspenseQuery(standingsQuery(owner, repo, login));
  const row = standings.people.find((r) => r.login?.toLowerCase() === login.toLowerCase());
  const top = row ? topLine(standings, placesFor(standings, row.key)) : null;
  if (!top) return <span className="t-body text-ink-3">Read {date(standings.repo.builtAt)}.</span>;
  return (
    <span className="inline-flex items-center gap-1.5 t-body-m text-brand-600">
      <Trophy size={14} aria-hidden />
      {top}
    </span>
  );
}

function Share(where: Where) {
  const found = useRepository(where.owner, where.repo);
  return found.report ? <ShareStanding {...where} /> : null;
}

function ShareStanding({ login, name, owner, repo }: Where) {
  const { origin } = Route.useLoaderData();
  const { data: standings } = useSuspenseQuery(standingsQuery(owner, repo, login));
  const row = standings.people.find((r) => r.login?.toLowerCase() === login.toLowerCase());
  if (!row || standings.repo.private) return null;
  return (
    <ShareButton
      origin={origin}
      title="Share where they stand"
      choices={[
        {
          id: "standing",
          title: "Standing",
          about: "Their place in each view.",
          url: `/api/cards/u/${login}/${owner}/${repo}/standing`,
          ...STANDING_CARD_SIZE,
          link: `/u/${login}/${owner}/${repo}`,
          share: `Where I stand in ${owner}/${repo}.`,
          alt: `${name} in ${owner}/${repo}`,
        },
        {
          id: "hall",
          title: "Hall of fame",
          about: "The repository’s people.",
          url: `/api/cards/gh/${owner}/${repo}/hall-of-fame`,
          ...hallOfFameCardSize(standings.people.length),
          link: `/gh/${owner}/${repo}`,
          share: `The people who built ${owner}/${repo}.`,
          alt: `The people who built ${owner}/${repo}`,
        },
      ]}
    />
  );
}

function Standing(where: Where) {
  const found = useRepository(where.owner, where.repo);
  if (found.report) return <Body {...where} />;
  return <NotRead found={found} {...where} />;
}

function NotRead({ found, ...where }: Where & { found: Lookup }) {
  const { owner, repo, name } = where;
  const queryClient = useQueryClient();
  const build = useMutation({
    mutationFn: () => startBuild({ data: { owner, repo } }),
    onSuccess: (next) => queryClient.setQueryData(lookupQuery(owner, repo).queryKey, next),
  });
  const full = `${owner}/${repo}`;
  const state = (
    title: string,
    text: string,
    action?: { label: string; onClick?: () => void; href?: string },
    kind: "empty" | "error" = "empty",
  ) => (
    <Section last>
      <SectionState kind={kind} title={title} text={text} action={action} minHeight={320} />
    </Section>
  );
  if (found.status === "not_found")
    return state(
      `GitHub shows no repository called ${full}`,
      `${FAILURE_WORDS.not_found} There is nothing to rank ${name} in.`,
      { label: `${name}’s Profile`, href: `/u/${where.login}` },
    );
  if (found.status === "private")
    return state(`${full} is private`, FAILURE_WORDS.private, {
      label: `${name}’s Profile`,
      href: `/u/${where.login}`,
    });
  if (running(found))
    return state(
      `Reading ${full}`,
      `${name}’s place in it shows here by itself when it is done; you can leave this page open.`,
      { label: "Watch it on the repository page", href: `/gh/${owner}/${repo}` },
    );
  const failed = found.build?.state === "failed" && found.build.reason ? found.build.reason : null;
  if (build.error)
    return state("The Build could not start", build.error.message, undefined, "error");
  return (
    <Section last>
      <SectionState
        icon={Play}
        title={`${PRODUCT} has not read ${full} yet`}
        text={
          failed && !found.canBuild
            ? FAILURE_WORDS[failed]
            : `Once its history is read, ${name}’s place in it shows here. Most repositories take under a minute.`
        }
        action={
          found.canBuild
            ? {
                label: build.isPending ? "Starting…" : `Read ${full}`,
                onClick: () => build.mutate(),
              }
            : { label: `${name}’s Profile`, href: `/u/${where.login}` }
        }
        minHeight={320}
      />
    </Section>
  );
}

const valueOf = (r: StandingRow, v: View): number | null => r[v];

function Places({ standings, row }: { standings: Standings; row: StandingRow }) {
  const places = placesFor(standings, row.key);
  return (
    <Columns>
      {viewsOf(standings).map((v) => {
        const p = places.find((x) => x.view === v.id);
        const value = valueOf(row, v.id);
        return (
          <div key={v.id} className="flex min-w-0 flex-1 flex-col gap-1.5" title={v.why}>
            <span className="t-small text-ink-3">{v.label}</span>
            {p ? (
              <span className="t-figure-l tabular-nums">
                <span className={p.place === 1 ? "text-brand-600" : "text-ink"}>#{p.place}</span>
                <span className="t-small text-ink-3"> of {grouped(p.of)}</span>
              </span>
            ) : (
              <span className="t-body text-ink-4">
                {STATUS_WORDS[row.statuses?.[v.id] ?? "read"]}
              </span>
            )}
            <Meter
              value={p ? p.of - p.place + 1 : 0}
              max={p?.of ?? 1}
              label={`${v.label}: place`}
            />
            <span className="t-small text-ink-2 tabular-nums">
              {value !== null
                ? `${v.id === "surviving" || v.id === "linesAdded" ? compact(value) : grouped(value)} ${value === 1 ? v.unit[0] : v.unit[1]}`
                : v.id === "surviving" && row.survivingStatus === "counting"
                  ? "Counting"
                  : STATUS_WORDS[row.statuses?.[v.id] ?? "read"]}
            </span>
          </div>
        );
      })}
    </Columns>
  );
}

function Neighbours({
  standings,
  row,
  view,
}: {
  standings: Standings;
  row: StandingRow;
  view: View;
}) {
  const mine = valueOf(row, view);
  const unit = VIEWS.find((v) => v.id === view)?.unit ?? ["", ""];
  if (mine === null || mine <= 0) return null;
  const valued = standings.people.filter((r) => (valueOf(r, view) ?? 0) > 0 && r.key !== row.key);
  const ahead = valued
    .filter((r) => (valueOf(r, view) ?? 0) > mine)
    .sort((a, b) => (valueOf(a, view) ?? 0) - (valueOf(b, view) ?? 0))[0];
  const behind = valued
    .filter((r) => (valueOf(r, view) ?? 0) < mine)
    .sort((a, b) => (valueOf(b, view) ?? 0) - (valueOf(a, view) ?? 0))[0];
  if (!ahead && !behind) return null;
  const line = (r: StandingRow, up: boolean) => (
    <Tr href={r.login ? `/u/${r.login}/${standings.repo.owner}/${standings.repo.name}` : undefined}>
      {up ? (
        <ArrowUp size={16} aria-hidden className="shrink-0 text-ink-3" />
      ) : (
        <ArrowDown size={16} aria-hidden className="shrink-0 text-ink-3" />
      )}
      <span className="flex-1">
        <PersonCell login={r.login} name={r.name} size={24} />
      </span>
      <span className="t-small text-ink-2 tabular-nums">
        {many(Math.abs((valueOf(r, view) ?? 0) - mine), unit[0], unit[1])} {up ? "ahead" : "behind"}
      </span>
    </Tr>
  );
  return (
    <Rows>
      {ahead ? (
        line(ahead, true)
      ) : (
        <Tr>
          <span className="t-body-m text-brand-600">Nobody ahead: first in this view.</span>
        </Tr>
      )}
      {behind ? (
        line(behind, false)
      ) : (
        <Tr>
          <span className="t-small text-ink-3">Nobody behind in this view.</span>
        </Tr>
      )}
    </Rows>
  );
}

function Body(where: Where) {
  const { login, owner, repo, name } = where;
  const { data: standings } = useSuspenseQuery(standingsQuery(owner, repo, login));
  const row = standings.people.find((r) => r.login?.toLowerCase() === login.toLowerCase());
  const [view, setView] = useState<View>(() => viewsOf(standings)[0]?.id ?? "commits");
  const label = VIEWS.find((v) => v.id === view)?.label ?? "";
  return (
    <>
      {row ? (
        <>
          <Section className="lg:flex-col! lg:gap-5!">
            <SecHead
              title="Their place in each view"
              sub="Counted from the top; those tied share the higher place. Never combined into one score."
            />
            <Places standings={standings} row={row} />
            <p className="m-0 flex flex-wrap items-center gap-x-2 t-small text-ink-3">
              {row.first
                ? `First commit ${date(row.first)}, last ${date(row.last ?? row.first)}.`
                : ""}
              {row.linesAdded !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <Signed added={row.linesAdded} removed={row.linesRemoved ?? 0} short /> lines
                  changed, lockfiles, generated files and bulk commits left out.
                </span>
              )}
            </p>
          </Section>
          <Section>
            <div className="flex w-full flex-col gap-3 lg:w-[560px]">
              <SecHead
                title="Next to them"
                sub={`Who is just ahead and just behind in ${label.toLowerCase()}.`}
              />
              <Neighbours standings={standings} row={row} view={view} />
            </div>
          </Section>
        </>
      ) : (
        <Section>
          <SectionState
            icon={UserRound}
            title={`${name} has nothing here that ${PRODUCT} has read`}
            text={`Read ${date(standings.repo.builtAt)}. Commits are tied to @${login} through the email GitHub knows for them; ones made under another email show under that name below.`}
            minHeight={200}
          />
        </Section>
      )}
      {standings.people.length > 0 && (
        <Section last className="lg:flex-col! lg:gap-4!">
          <SecHead
            title="Everyone"
            sub={`${owner} / ${repo}, place by place in the view chosen.`}
          />
          <Leaderboard standings={standings} focus={login} view={view} onView={setView} />
        </Section>
      )}
    </>
  );
}
