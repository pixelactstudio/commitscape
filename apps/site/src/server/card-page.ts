import "@tanstack/react-start/server-only";
import type { CardData } from "@commitscape/data";
import {
  addressOf,
  CARDS,
  DEFAULT_OPTIONS,
  sizeOf,
  type CardEntry,
  type CardForm,
  type CardShape,
  type DrawnKind,
} from "@commitscape/ui";
import { composeCard } from "@commitscape/ui/cards/render";
import * as read from "./card-data";
import { engineOf } from "./engine";
import { SiteError } from "./http";
import type { Deps } from "./repos";

export type CardPage =
  | { status: "reading" }
  | { status: "ok"; greeting: string; entries: CardEntry[] };

const PERSON_KINDS = [
  "years",
  "year",
  "where",
  "languages",
  "still",
  "works",
  "milestone",
  "days",
  "numbers",
] as const;

const REPO_KINDS = ["repository", "people", "land", "age", "release", "repo-numbers"] as const;

const form = (kind: DrawnKind, base: string, shape: CardShape = "card"): CardForm => ({
  kind,
  shape,
  base,
  narrow: CARDS[kind].narrow,
  ...sizeOf(kind),
});

function entry<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  group: string,
  id: string,
  photo: boolean,
  forms: CardForm[],
): CardEntry {
  const draft = composeCard(kind, data, {
    theme: "light",
    options: DEFAULT_OPTIONS,
    images: {},
    site: "",
  });
  return {
    id,
    group,
    title: draft.title,
    line: draft.line,
    alt: draft.alt,
    href: draft.path,
    photo,
    forms,
  };
}

const unlessMissing = <T>(found: Promise<T>): Promise<T | null> =>
  found.catch((e: unknown) => {
    if (e instanceof SiteError && e.status === 404) return null;
    throw e;
  });

function personEntries(data: NonNullable<Awaited<ReturnType<typeof read.personCardData>>>) {
  const base = `/api/cards/u/${data.person.login}`;
  const others = [
    form("strip", `${base}/strip`, "strip"),
    form("preview", `${base}/preview`, "preview"),
  ];
  return PERSON_KINDS.flatMap((kind) => {
    const name =
      kind === "milestone" ? data.milestone && `milestone-${data.milestone.id}` : addressOf(kind);
    if (!name) return [];
    return entry(kind, data, "You", kind, true, [form(kind, `${base}/${name}`), ...others]);
  });
}

async function repositoryEntries(deps: Deps, owner: string, repo: string): Promise<CardEntry[]> {
  const base = `/api/cards/gh/${owner}/${repo}`;
  const strip = form("repo-strip", `${base}/strip`, "strip");
  const sources = {
    repository: read.repositoryCardData,
    people: read.peopleCardData,
    land: read.landCardData,
    age: read.ageCardData,
    release: (d: Deps, o: string, r: string) => read.releaseCardData(d, o, r, null),
    "repo-numbers": read.repoNumbersCardData,
  };
  const found = await Promise.all(
    REPO_KINDS.map(async (kind) => {
      const data = await unlessMissing<CardData[typeof kind] | null>(
        sources[kind](deps, owner, repo),
      );
      if (!data) return null;
      return entry(kind, data as never, "A repository", kind, false, [
        form(kind, `${base}/${addressOf(kind)}`),
        strip,
      ]);
    }),
  );
  return found.filter((e) => e !== null);
}

async function withSomebody(deps: Deps, login: string, chosen?: string): Promise<CardEntry[]> {
  const profile = chosen ? null : await read.storedProfile(deps, login);
  const often = [...(profile?.partners ?? [])]
    .sort((a, b) => b.reviewedTheirs + b.reviewedYours - a.reviewedTheirs - a.reviewedYours)
    .slice(0, 5)
    .map((p) => p.login);
  for (const other of chosen ? [chosen] : often) {
    if (!(await read.storedProfile(deps, other))) continue;
    const data = await unlessMissing(read.versusCardData(deps, login, other));
    if (!data) continue;
    const base = `/api/cards/vs/${data.a.login}/${data.b.login}/versus`;
    const found = entry("versus", data, "With somebody", "versus", true, [form("versus", base)]);
    return [{ ...found, line: `With ${data.b.name}` }];
  }
  return [];
}

/** Every Card a person's Cards page offers: theirs, their place in one repository, a Versus, that repository's and an organisation's. */
export async function cardPage(
  deps: Deps,
  login: string,
  asked: { repo?: string; org?: string; vs?: string } = {},
): Promise<CardPage> {
  const person = await read.personCardData(deps, login);
  if (!person) return { status: "reading" };
  const worked = (await engineOf(deps, read.anonymous, login)).repos
    .filter((r) => !r.private)
    .sort((a, b) => b.commits - a.commits);
  const [owner, repo] = asked.repo?.split("/") ?? [worked[0]?.owner, worked[0]?.name];
  const own = person.person.login.toLowerCase();
  const organisation = asked.org ?? (owner && owner.toLowerCase() !== own ? owner : null);

  const [place, versus, repository, projects] = await Promise.all([
    owner && repo ? unlessMissing(read.placeCardData(deps, login, owner, repo)) : null,
    withSomebody(deps, login, asked.vs),
    owner && repo ? repositoryEntries(deps, owner, repo) : [],
    organisation ? read.organisationCardData(deps, organisation) : null,
  ]);
  const entries = [
    ...personEntries(person),
    ...(place
      ? [
          entry("place", place, `You in ${place.repo.name}`, "place", true, [
            form(
              "place",
              `/api/cards/u/${person.person.login}/${place.repo.owner}/${place.repo.name}/place`,
            ),
          ]),
        ]
      : []),
    ...versus,
    ...repository,
    ...(projects && projects.projects.length > (asked.org ? 0 : 1)
      ? [
          entry("organisation", projects, "An organisation", "organisation", false, [
            form("organisation", `/api/cards/org/${projects.owner}/projects`),
          ]),
        ]
      : []),
  ];
  const first = person.person.name.split(" ")[0] ?? person.person.login;
  return { status: "ok", greeting: `Hi, I am ${first}`, entries };
}
