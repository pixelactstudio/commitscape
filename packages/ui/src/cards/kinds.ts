import type { CardData, CardKind } from "@commitscape/data";

export type { CardKind };

/** A Card that is a picture drawn from data: every kind but the badges. */
export type DrawnKind = keyof CardData;

export type CardSubject = "person" | "place" | "versus" | "repository" | "organisation";

export type CardShape = "card" | "strip" | "preview";

/** Raised when Cards are drawn differently, so stored pictures are drawn again. */
export const CARD_DESIGN = 12;

export const CARD_SIZE = { width: 480, height: 240 };
export const NARROW_SIZE = { width: 344, height: 232 };
export const STRIP_SIZE = { width: 480, height: 88 };
export const PREVIEW_SIZE = { width: 600, height: 315 };

type Spec = { subject: CardSubject; narrow: boolean; about: string };

const spec = (subject: CardSubject, about: string, narrow = false): Spec => ({
  subject,
  about,
  narrow,
});

/** Every drawn Card: what it is about, what it shows in a sentence, and whether it has a form for a narrow page. */
export const CARDS: Record<DrawnKind, Spec> = {
  years: spec(
    "person",
    "Everything since the first contribution: a ring is a year, further out where a month had more.",
    true,
  ),
  year: spec("person", "What you made stands above the line, reviews lie under it.", true),
  days: spec("person", "A block is a day, taller where you did more."),
  numbers: spec("person", "Pull requests merged, reviews, lines that still run and contributions."),
  where: spec("person", "An island is a repository, as large as your work in it."),
  languages: spec(
    "person",
    "What you wrote in since the first year, and what you write in now.",
    true,
  ),
  still: spec("person", "How many of the lines you wrote are still in use."),
  works: spec("person", "Builder, Reviewer and the others, by a rule anybody can read."),
  milestone: spec("person", "One mark for each.", true),
  strip: spec("person", "For the head of a README: the rings, a name and one line."),
  preview: spec("person", "What a link brings with it into a chat or a post."),
  place: spec("place", "Everybody who committed in 12 months, the most first, and where you are."),
  versus: spec("versus", "Two people over the same 12 months, back to back."),
  repository: spec("repository", "12 months of commits in its five largest folders.", true),
  people: spec("repository", "The people with the most commits in 12 months."),
  land: spec(
    "repository",
    "Every file as a column of land, as tall as its lines and stronger where it changed more often.",
  ),
  age: spec("repository", "The code cut open: a layer is a year."),
  release: spec("repository", "How the commits of the latest release came together."),
  "repo-numbers": spec("repository", "Stars, lines, people and releases."),
  "repo-strip": spec(
    "repository",
    "For the head of a README: what it is, and who made the most of it.",
  ),
  organisation: spec("organisation", "An island is a project, as large as its code."),
};

/** The shape a Card has by itself: the strips and the link preview that show no other Card. */
export const shapeOf = (kind: DrawnKind): CardShape =>
  kind === "preview" ? "preview" : kind === "strip" || kind === "repo-strip" ? "strip" : "card";

export function sizeOf(
  kind: DrawnKind,
  narrow = false,
  asked: CardShape = "card",
): { width: number; height: number } {
  const own = shapeOf(kind);
  const shape = own === "card" ? asked : own;
  if (shape === "strip") return STRIP_SIZE;
  if (shape === "preview") return PREVIEW_SIZE;
  return narrow && CARDS[kind].narrow ? NARROW_SIZE : CARD_SIZE;
}

const ADDRESSES: Record<CardSubject, Record<string, DrawnKind>> = {
  person: {
    years: "years",
    year: "year",
    days: "days",
    numbers: "numbers",
    where: "where",
    languages: "languages",
    still: "still",
    works: "works",
    milestone: "milestone",
    strip: "strip",
    preview: "preview",
    totals: "numbers",
    survival: "still",
    repositories: "where",
    calendar: "days",
    archetype: "works",
  },
  place: { place: "place", standing: "place" },
  versus: { versus: "versus" },
  repository: {
    repository: "repository",
    people: "people",
    land: "land",
    age: "age",
    release: "release",
    numbers: "repo-numbers",
    strip: "repo-strip",
    "hall-of-fame": "people",
    "repo-faces": "people",
    "repo-compact": "repo-strip",
    "repo-stats": "repo-numbers",
    "repo-activity": "repository",
  },
  organisation: { projects: "organisation" },
};

export type Addressed = { kind: DrawnKind; milestone: string | null };

/** The Card an address names, the ones of earlier designs too; null when there is none. */
export function cardAt(subject: CardSubject, name: string): Addressed | null {
  const reached = /^(?:achievement|milestone)-([a-z0-9-]+)$/.exec(name);
  if (reached) return subject === "person" ? { kind: "milestone", milestone: reached[1]! } : null;
  const names = ADDRESSES[subject];
  return Object.hasOwn(names, name) ? { kind: names[name]!, milestone: null } : null;
}

/** The name a Card has in its address. */
export function addressOf(kind: DrawnKind): string {
  return kind === "repo-numbers"
    ? "numbers"
    : kind === "repo-strip"
      ? "strip"
      : kind === "organisation"
        ? "projects"
        : kind;
}
