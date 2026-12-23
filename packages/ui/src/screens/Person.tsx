import { useMemo, useState } from "react";
import { useSuspenseQueries } from "@tanstack/react-query";
import {
  type Crowd,
  type Falls,
  type Land,
  type Params,
  type PersonParts,
  type Person as PersonAnswer,
  type PullAsk,
  type PullList,
} from "@commitscape/data";
import { useLazyData, useSection, useSource } from "../data";
import { Notice, Person } from "../ds";
import { gitKey, useGitOptional } from "../git/source";
import { grouped } from "../format";
import { useTo } from "../entityLink";
import * as to from "../to";
import { TERRAIN } from "../words";
import { askOf, spanOf, useReviews } from "./people/data";
import { PeopleTrouble } from "./people/Trouble";
import type { Whole } from "./person/PersonLand";
import { PersonView, type Merged } from "./person/PersonView";
import { useLoginOf, useReader } from "../reader";
import { useReload } from "./reload";
import type { ScreenProps } from "./props";

/** The person's merged pull requests of the Window and how many there were in all, where the Site has them. */
function useMerged(login: string | null, params: Params): Merged {
  const git = useGitOptional();
  const ask = askOf(params);
  const asked: (PullAsk | null)[] = [
    login === null ? null : { ...ask, state: "merged", author: login, per: 10 },
    login === null ? null : { ...ask, state: "merged", per: 10 },
  ];
  const [mine, all] = useSuspenseQueries({
    queries: asked.map((one) => ({
      queryKey: git && one ? gitKey(git, "pulls", JSON.stringify(one)) : ["git", "none", "pulls"],
      queryFn: (): Promise<PullList | null | "failed"> =>
        git && one ? git.pulls(one).catch(() => "failed" as const) : Promise.resolve(null),
      staleTime: 60_000,
      retry: false,
    })),
  });
  const own = mine?.data;
  const total = all?.data;
  if (own === "failed" || total === "failed") return "failed";
  return own && total ? { mine: own, all: total.total } : null;
}

function WorksWith({ params, id }: { params: Params; id: number }) {
  const { href } = useTo();
  const reader = useReader();
  const loginOf = useLoginOf();
  const answer = useSection<PersonAnswer>("/api/person", { ...params, id });
  const rows = (answer.data?.works_with ?? []).slice(0, 4);
  if (rows.length === 0) return null;
  return (
    <section aria-label="Works with" className="flex flex-col gap-3 px-6 max-lg:hidden">
      <div className="border-t border-line-default pt-6">
        <h3 className="type-heading-16 text-primary">Works with</h3>
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.person.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <Person
                name={r.person.name}
                login={loginOf(r.person)}
                who={r.person.id === reader.id ? "you" : "somebody"}
                size={20}
                href={href(to.person(r.person.id))}
              />
            </span>
            <span className="type-body-14 text-primary">{grouped(r.files)}</span>
          </li>
        ))}
      </ul>
      <p className="type-small-13 text-tertiary">Files you both changed.</p>
    </section>
  );
}

/** The whole code with what one person is the main owner of in it, asked without holding up the page. */
function useWhole(params: Params, id: number): Whole | "loading" | null {
  const land = useLazyData<Land>("/api/land", params);
  const falls = useLazyData<Falls>("/api/falls", { id });
  const fall = falls.data?.people.find((p) => p.person.id === id) ?? null;
  return useMemo(() => {
    if (land.data && falls.data && fall) return { land: land.data, falls: falls.data, fall };
    return land.error || falls.error || (falls.data && !falls.stale) ? null : "loading";
  }, [land.data, land.error, falls.data, falls.error, falls.stale, fall]);
}

/** The person's name for the page bar, read from the same answer as their page. */
export function PersonName({ params, id }: { params: Params; id: number }) {
  const reader = useReader();
  const answer = useSection<PersonParts>("/api/person/parts", { ...params, id });
  if (!answer.data) return <>Person</>;
  return <>{reader.id === id ? "You" : answer.data.person.name}</>;
}

/** One person in a repository. */
export function PersonScreen({ params, meta, route, go, id }: ScreenProps & { id: number }) {
  const { href, go: open } = useTo();
  const reload = useReload();
  const reader = useReader();
  const loginOf = useLoginOf();
  const answer = useSection<PersonParts>("/api/person/parts", { ...params, id });
  const parts = answer.data;
  const login = parts ? loginOf(parts.person) : null;
  const reviews = useReviews(params);
  const merged = useMerged(login, params);
  const whole = useWhole(params, id);
  const terrain = !!useSource().atlas;
  const crowd = useSection<Crowd>("/api/crowd", params);
  const [showAll, setShowAll] = useState(false);
  const others = new Map<string, { name: string; id: number }>();
  for (const life of crowd.data?.lives ?? []) {
    const theirs = loginOf(life.person)?.toLowerCase();
    if (theirs) others.set(theirs, { name: life.person.name, id: life.person.id });
  }

  if (answer.missing)
    return <Notice kind="old">This Report does not keep the detail of this person.</Notice>;
  if (!parts) return <PeopleTrouble missing={false} onRetry={reload} />;
  const { window } = spanOf(params, meta.anchor);
  const you = reader.id === parts.person.id;
  const repo = meta.name.split("/").at(-1) ?? meta.name;
  return (
    <PersonView
      parts={parts}
      whole={whole}
      repo={repo}
      window={window}
      anchor={meta.anchor}
      login={login}
      you={you}
      readerLogin={reader.login}
      readerId={reader.id}
      reviews={reviews}
      merged={merged}
      others={others}
      showAll={showAll || route.view === "all"}
      onShowAll={() => {
        setShowAll(true);
        go({ view: "all" }, true);
      }}
      links={{
        person: (other) => href(to.person(other)),
        commits: href(to.personCommits(parts.person.id)),
        terrain: href({ screen: "universe", person: parts.person.id }),
        risk: href({ screen: "risk" }),
        pullsBy: (who) => href(to.pullsBy(who)),
        pull: (n) => href(to.pull(n)),
        folder: (path) => href(to.folder(path)),
        onFile: (path) => open(to.file(path)),
        onPlace: (path) => open(terrain ? { screen: "universe", folder: path } : to.folder(path)),
        place: terrain ? TERRAIN : "Files",
      }}
      worksWith={reviews === null ? <WorksWith params={params} id={parts.person.id} /> : undefined}
    />
  );
}
