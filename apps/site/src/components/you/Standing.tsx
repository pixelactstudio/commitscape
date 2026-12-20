import { useState } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Play, UserRound } from "lucide-react";
import { STATUS_WORDS, VIEWS, type Place, type View } from "@commitscape/data";
import { compact, grouped } from "@commitscape/ui";
import {
  Button,
  Cell,
  cx,
  Meter,
  MoreLink,
  RepoCell,
  Rows,
  SectionState,
  Skel,
  Th,
  Tr,
} from "@commitscape/ui/sheet";
import { startBuild } from "#/functions/repos";
import { dashboardQuery, engineQuery, profileQuery, standingsQuery } from "#/lib/queries";
import { standRows, type StandRow } from "#/lib/stand";

const SHOWN = 6;
const STANDING_W = 112;

const HEAD: Record<View, string> = {
  surviving: "Surviving Lines",
  prsMerged: "Merged",
  reviews: "Reviews",
  linesAdded: "Lines added",
  commits: "Commits",
};
const UNIT: Record<View, [string, string]> = {
  surviving: ["line", "lines"],
  prsMerged: ["merged", "merged"],
  reviews: ["review", "reviews"],
  linesAdded: ["line", "lines"],
  commits: ["commit", "commits"],
};

/** Where a person stands in every repository they work in: their place in each view with the number behind it where a Report exists, never combined; a Build under way; or, with no Report yet, a way to build one. */
export function WhereYouStand({ login, you = false }: { login: string; you?: boolean }) {
  const { data: engine } = useSuspenseQuery(engineQuery(login));
  const profile = useQuery(profileQuery(login)).data;
  const dash = useQuery({ ...dashboardQuery(), enabled: you }).data;
  const [all, setAll] = useState(false);
  const repos = standRows(
    engine.repos,
    profile?.repositories ?? [],
    you ? (dash?.repositories ?? []) : [],
  );
  if (repos.length === 0)
    return (
      <SectionState
        title="No repositories with your commits yet"
        text={
          you
            ? "Once GitHub counts a commit of yours in a repository, it shows here with your place in it."
            : "GitHub counts no commit of theirs in any repository yet."
        }
        minHeight={160}
      />
    );
  const shown = all ? repos : repos.slice(0, SHOWN);
  return (
    <div className="flex w-full flex-col overflow-x-auto">
      <div className="min-w-[860px]">
        <Th>
          <Cell w={228}>Repository</Cell>
          <Cell w={96}>{you ? "Your commits" : "Commits"}</Cell>
          <Cell grow />
          {VIEWS.map((v) => (
            <Cell key={v.id} w={STANDING_W}>
              {HEAD[v.id]}
            </Cell>
          ))}
        </Th>
        <Rows className="border-t border-rule">
          {shown.map((r) =>
            r.state === "report" ? (
              <Row key={`${r.owner}/${r.name}`} repo={r} login={login} you={you} />
            ) : (
              <Pending key={`${r.owner}/${r.name}`} repo={r} you={you} />
            ),
          )}
        </Rows>
        {repos.length > SHOWN && (
          <div className="flex h-9 items-center border-t border-rule px-2">
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? "Show fewer" : `${repos.length - SHOWN} more repositories`}
            </MoreLink>
          </div>
        )}
      </div>
    </div>
  );
}

const SPAN = STANDING_W * 5 + 16 * 4;

function Pending({ repo, you }: { repo: StandRow; you: boolean }) {
  const client = useQueryClient();
  const build = useMutation({
    mutationFn: () => startBuild({ data: { owner: repo.owner, repo: repo.name } }),
    onSettled: () => client.invalidateQueries({ queryKey: dashboardQuery().queryKey }),
  });
  return (
    <Tr className="min-h-[60px]">
      <Cell w={228}>
        <RepoCell
          owner={repo.owner}
          name={repo.name}
          href={`/gh/${repo.owner}/${repo.name}`}
          meta={repo.language ?? undefined}
        />
      </Cell>
      <Cell w={96}>
        <span className="t-body-m text-ink tabular-nums">{grouped(repo.commits)}</span>
      </Cell>
      <Cell grow />
      {repo.state === "building" || build.isSuccess ? (
        <Cell w={SPAN} className="flex-col items-stretch gap-1.5">
          <span className="flex items-center justify-between gap-3 t-small">
            <span className="text-ink-2">
              Building the Report; your places show when it is done.
            </span>
            {repo.progress !== null && (
              <span className="t-small-m text-brand-600 tabular-nums">
                {Math.round(repo.progress)}%
              </span>
            )}
          </span>
          <Meter value={repo.progress ?? 0} max={100} label="Build progress" />
        </Cell>
      ) : (
        <Cell w={SPAN} className="gap-3">
          <span className="flex-1 t-body text-ink-3">
            No Report yet. Build it to see {you ? "your" : "their"} place among its people.
          </span>
          {you && (
            <Button size="sm" icon={Play} onClick={() => build.mutate()} disabled={build.isPending}>
              Build
            </Button>
          )}
        </Cell>
      )}
    </Tr>
  );
}

function Row({ repo: stand, login, you }: { repo: StandRow; login: string; you: boolean }) {
  const repo = stand.engine as NonNullable<StandRow["engine"]>;
  const language = stand.language;
  const { data, isPending, isError } = useQuery(standingsQuery(repo.owner, repo.name, login, 1));
  const row = data?.people.find((p) => p.login?.toLowerCase() === login.toLowerCase());
  const places: Place[] = row ? (data?.places?.[row.key] ?? []) : [];
  const people = data ? (data.total ?? data.counted) : null;
  const alone = people !== null && people <= 1;
  const counting = row?.survivingStatus === "counting";
  const span = SPAN;
  const meta = [
    language,
    people !== null ? (alone ? (you ? "only you" : "alone") : `${grouped(people)} people`) : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Tr
      className="min-h-[60px]"
      href={`/gh/${repo.owner}/${repo.name}?screen=people${row ? `&id=${row.key}` : ""}`}
    >
      <Cell w={228}>
        <RepoCell owner={repo.owner} name={repo.name} meta={meta || undefined} />
      </Cell>
      <Cell w={96}>
        <span className="t-body-m text-ink tabular-nums">{grouped(repo.commits)}</span>
      </Cell>
      <Cell grow />
      {isPending ? (
        <Cell w={span}>
          <Skel w="70%" />
        </Cell>
      ) : isError || !data ? (
        <Cell w={span}>
          <span className="t-small text-ink-3">Standings could not be read just now.</span>
        </Cell>
      ) : alone ? (
        <Cell w={span} className="gap-2">
          <UserRound size={16} aria-hidden className="shrink-0 text-ink-3" />
          <span className="t-body text-ink-3">
            A repository of one has no Standings.
            {repo.surviving.lines
              ? ` ${compact(repo.surviving.lines)} lines of ${you ? "yours" : "theirs"} still run here.`
              : ""}
          </span>
        </Cell>
      ) : counting && places.length === 0 ? (
        <Cell w={span}>
          <span className="t-small text-ink-2">
            Counting Surviving Lines; your places show when it is done.
          </span>
        </Cell>
      ) : (
        VIEWS.map((v) => {
          const p = places.find((x) => x.view === v.id);
          const best = p && places.every((x) => p.place / p.of <= x.place / x.of);
          return (
            <Cell key={v.id} w={STANDING_W} className="flex-col items-start">
              {p && p.of <= 1 ? (
                <span className="t-small text-ink-3">Only one counted</span>
              ) : p ? (
                <>
                  <span className="t-body tabular-nums">
                    <span
                      className={best ? "font-semibold text-brand-600" : "font-semibold text-ink"}
                    >
                      #{p.place}
                    </span>
                    <span className={best ? "text-brand-600" : "text-ink-3"}>
                      {" "}
                      of {grouped(p.of)}
                    </span>
                  </span>
                  <span className="t-small text-ink-3 tabular-nums">
                    {compact(p.value)} {UNIT[v.id][p.value === 1 ? 0 : 1]}
                  </span>
                </>
              ) : (
                <span
                  className={cx(
                    "t-small",
                    row?.statuses?.[v.id] === "reading" ? "text-ink-3" : "text-ink-4",
                  )}
                >
                  {v.id === "surviving" && counting
                    ? "Counting"
                    : row?.statuses
                      ? STATUS_WORDS[row.statuses[v.id]]
                      : "Not read yet"}
                </span>
              )}
            </Cell>
          );
        })
      )}
    </Tr>
  );
}
