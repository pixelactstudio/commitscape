import { useState } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { UserRound } from "lucide-react";
import { STATUS_WORDS, VIEWS, type EngineRepo, type Place, type View } from "@commitscape/data";
import { compact, grouped } from "@commitscape/ui";
import {
  Cell,
  cx,
  MoreLink,
  RepoCell,
  Rows,
  SectionState,
  Skel,
  Th,
  Tr,
} from "@commitscape/ui/sheet";
import { engineQuery, profileQuery, standingsQuery } from "#/lib/queries";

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

/** Where a person stands in each repository commitscape has read: their place in each view, with the number behind it, never combined. */
export function WhereYouStand({ login, you = false }: { login: string; you?: boolean }) {
  const { data: engine } = useSuspenseQuery(engineQuery(login));
  const profile = useQuery(profileQuery(login)).data;
  const [all, setAll] = useState(false);
  const repos = engine.repos;
  if (repos.length === 0)
    return (
      <SectionState
        title="No repositories read yet"
        text={
          you
            ? "Open a repository you work in and commitscape reads it; your place in it shows here."
            : "commitscape has read no repository they work in yet."
        }
        minHeight={160}
      />
    );
  const shown = all ? repos : repos.slice(0, SHOWN);
  const language = (r: EngineRepo) =>
    profile?.repositories.find(
      (p) => `${p.owner}/${p.name}`.toLowerCase() === `${r.owner}/${r.name}`.toLowerCase(),
    )?.language ?? null;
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
          {shown.map((r) => (
            <Row
              key={`${r.owner}/${r.name}`}
              repo={r}
              login={login}
              language={language(r)}
              you={you}
            />
          ))}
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

function Row({
  repo,
  login,
  language,
  you,
}: {
  repo: EngineRepo;
  login: string;
  language: string | null;
  you: boolean;
}) {
  const { data, isPending, isError } = useQuery(standingsQuery(repo.owner, repo.name, login, 1));
  const row = data?.people.find((p) => p.login?.toLowerCase() === login.toLowerCase());
  const places: Place[] = row ? (data?.places?.[row.key] ?? []) : [];
  const people = data ? (data.total ?? data.counted) : null;
  const alone = people !== null && people <= 1;
  const counting = row?.survivingStatus === "counting";
  const span = STANDING_W * 5 + 16 * 4;
  const meta = [
    language,
    people !== null ? (alone ? (you ? "only you" : "alone") : `${grouped(people)} people`) : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Tr className="min-h-[60px]" href={`/u/${login}/${repo.owner}/${repo.name}`}>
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
