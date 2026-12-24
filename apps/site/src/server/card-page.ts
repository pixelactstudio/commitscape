import "@tanstack/react-start/server-only";
import type { CardData } from "@commitscape/data";
import {
  addressOf,
  CARDS,
  DEFAULT_OPTIONS,
  sizeOf,
  type CardAbout,
  type CardEntry,
  type CardForm,
  type CardSuggestions,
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
  | {
      status: "ok";
      greeting: string;
      entries: CardEntry[];
      about: CardAbout;
      suggestions: CardSuggestions;
    };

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

const SHAPES: CardShape[] = ["card", "strip", "preview"];

/** Every shape a Card is offered in, each a picture of that same Card. */
const formsOf = (kind: DrawnKind, base: string): CardForm[] =>
  SHAPES.map((shape) => ({
    kind,
    shape,
    base,
    narrow: shape === "card" && CARDS[kind].narrow,
    ...sizeOf(kind, false, shape),
  }));

function entry<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  group: string,
  id: string,
  photo: boolean,
  base: string,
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
    subject: CARDS[kind].subject,
    title: draft.title,
    line: draft.line,
    what: CARDS[kind].about,
    alt: draft.alt,
    href: draft.path,
    photo,
    forms: formsOf(kind, base),
  };
}

const unlessMissing = <T>(found: Promise<T>): Promise<T | null> =>
  found.catch((e: unknown) => {
    if (e instanceof SiteError && e.status === 404) return null;
    throw e;
  });

function personEntries(data: NonNullable<Awaited<ReturnType<typeof read.personCardData>>>) {
  const base = `/api/cards/u/${data.person.login}`;
  return PERSON_KINDS.flatMap((kind) => {
    const name =
      kind === "milestone" ? data.milestone && `milestone-${data.milestone.id}` : addressOf(kind);
    if (!name) return [];
    return entry(kind, data, "You", kind, true, `${base}/${name}`);
  });
}

async function repositoryEntries(deps: Deps, owner: string, repo: string): Promise<CardEntry[]> {
  const base = `/api/cards/gh/${owner}/${repo}`;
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
      return entry(
        kind,
        data as never,
        "A repository",
        kind,
        false,
        `${base}/${addressOf(kind)}`,
      );
    }),
  );
  return found.filter((e) => e !== null);
}

async function withSomebody(
  deps: Deps,
  login: string,
  chosen?: string,
): Promise<{ entries: CardEntry[]; name: string | null; often: string[] }> {
  const profile = await read.storedProfile(deps, login);
  const often = [...(profile?.partners ?? [])]
    .sort((a, b) => b.reviewedTheirs + b.reviewedYours - a.reviewedTheirs - a.reviewedYours)
    .slice(0, 8)
    .map((p) => p.login);
  for (const other of chosen ? [chosen] : often.slice(0, 5)) {
    if (!(await read.storedProfile(deps, other))) continue;
    const data = await unlessMissing(read.versusCardData(deps, login, other));
    if (!data) continue;
    const base = `/api/cards/vs/${data.a.login}/${data.b.login}/versus`;
    const found = entry("versus", data, "With somebody", "versus", true, base);
    return { entries: [{ ...found, line: `With ${data.b.name}` }], name: data.b.login, often };
  }
  return { entries: [], name: chosen ?? null, often };
}

const MOST_SUGGESTED = 40;

const times = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What the choosers of the Cards page offer first: the repositories they work in, the most commits first, the owners of those that are not their own, and the people they work with. */
export function suggestionsOf(
  worked: readonly { owner: string; name: string; commits: number }[],
  own: string,
  people: readonly string[],
): CardSuggestions {
  const owners = new Map<string, number>();
  for (const r of worked)
    if (r.owner.toLowerCase() !== own.toLowerCase())
      owners.set(r.owner, (owners.get(r.owner) ?? 0) + 1);
  return {
    repositories: worked.slice(0, MOST_SUGGESTED).map((r) => ({
      value: `${r.owner}/${r.name}`,
      label: `${r.owner}/${r.name}`,
      hint: times(r.commits, "commit", "commits"),
    })),
    organisations: [...owners].slice(0, MOST_SUGGESTED).map(([name, n]) => ({
      value: name,
      label: name,
      hint: times(n, "repository", "repositories"),
    })),
    people: people.map((p) => ({ value: p, label: `@${p}` })),
  };
}

/** Every Card a person's Cards page offers: theirs, their place in one repository, a Versus, that repository's and an organisation's. Each of the three that is about something else says what: the one asked for in the address, or else the one they work in most. */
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
          entry(
            "place",
            place,
            `You in ${place.repo.name}`,
            "place",
            true,
            `/api/cards/u/${person.person.login}/${place.repo.owner}/${place.repo.name}/place`,
          ),
        ]
      : []),
    ...versus.entries,
    ...repository,
    ...(projects && projects.projects.length > 0
      ? [
          entry(
            "organisation",
            projects,
            "An organisation",
            "organisation",
            false,
            `/api/cards/org/${projects.owner}/projects`,
          ),
        ]
      : []),
  ];
  const first = person.person.name.split(" ")[0] ?? person.person.login;
  return {
    status: "ok",
    greeting: `Hi, I am ${first}`,
    entries,
    about: {
      repository: owner && repo ? { name: `${owner}/${repo}`, given: !!asked.repo } : null,
      organisation: organisation
        ? { name: projects?.owner ?? organisation, given: !!asked.org }
        : null,
      versus: versus.name ? { name: versus.name, given: !!asked.vs } : null,
    },
    suggestions: suggestionsOf(worked, own, versus.often),
  };
}
