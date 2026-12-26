import type { CardData, PersonCardData, RepoCardData } from "@commitscape/data";
import {
  DAY,
  END,
  FILES,
  FOLDERS,
  KILO_LINES_BY_YEAR,
  PUBLIC,
  RELEASE_340,
} from "@commitscape/ui/atlas";
import { renderCard } from "@commitscape/ui/cards/render";
import type { DrawnKind } from "@commitscape/ui/cards/kinds";
import { APP_URL } from "./env";
import { LINES, WEEKS } from "./page/atlas";

const TODAY = Math.floor(END / DAY);
const YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
const COMMITS_BY_HEAT = [0, 2, 5, 15, 30];

const person: PersonCardData = {
  person: { login: "mayachen", name: "Maya Chen" },
  end: TODAY,
  days: PUBLIC.years.flatMap((year) => year.days),
  totals: { contributions: PUBLIC.allTime, prsMerged: PUBLIC.merged, reviews: PUBLIC.reviews },
  repositories: PUBLIC.rows.map(({ name, made, reviewed }) => ({ name, made, reviewed })),
  repositoryCount: PUBLIC.repositories,
  languages: {
    years: [...PUBLIC.languages.years],
    list: PUBLIC.languages.names.map((name, k) => ({ name, values: PUBLIC.languages.values[k]! })),
  },
  surviving: null,
  work: null,
  milestone: null,
};

const repo: RepoCardData = { owner: "northwind", name: "atlas", weeks: WEEKS };

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

const land: CardData["land"] = {
  repo,
  files: FILES.map((f, i) => ({
    path: `${f.folder}/${f.part}/${f.name ?? i}`,
    lines: f.lines,
    commits: f.commits ?? COMMITS_BY_HEAT[f.heat]!,
  })),
  rest: [],
  lines: LINES,
  folders: FOLDERS.length,
};

function age(): CardData["age"] {
  const counts = YEARS.map(
    (_, i) => sum(FOLDERS.map((f) => KILO_LINES_BY_YEAR[f.name][YEARS.length - 1 - i]!)) * 1000,
  );
  return {
    repo,
    by: "lines",
    years: YEARS,
    counts,
    total: sum(counts),
    before: { year: 2023, count: sum(counts.filter((_, i) => YEARS[i]! < 2023)) },
  };
}

const release: CardData["release"] = {
  repo,
  tag: "v3.4.0",
  at: Date.UTC(2026, 11, 9) / 1000,
  commits: RELEASE_340.commits,
  people: RELEASE_340.contributors,
  days: RELEASE_340.days.length,
  build: RELEASE_340.days.map((_, i) => ({
    day: TODAY - RELEASE_340.days.length + i,
    kinds: RELEASE_340.kinds.map(([kind], k) => ({ kind, count: RELEASE_340.by[k]![i]! })),
  })),
};

export type ShelfCard = {
  name: DrawnKind;
  alt: string;
  narrow: boolean;
  files: Record<string, string>;
};

/** Where a Card's picture lies on the page's host. */
export const cardPath = (name: DrawnKind, theme: "light" | "dark", narrow = false) =>
  `/cards/${narrow ? "narrow-" : ""}${name}-${theme}.svg`;

const THEMES = ["light", "dark"] as const;

async function drawn<K extends DrawnKind>(
  kind: K,
  data: CardData[K],
  narrow: boolean,
): Promise<ShelfCard> {
  const files: Record<string, string> = {};
  let alt = "";
  for (const theme of THEMES)
    for (const small of narrow ? [false, true] : [false]) {
      const card = await renderCard(kind, data, {
        theme,
        options: { colour: "land", photo: true, shape: "card", narrow: small },
        images: {},
        site: new URL(APP_URL).host,
      });
      files[cardPath(kind, theme, small)] = card.still;
      alt = card.alt;
    }
  return { name: kind, alt, narrow, files };
}

/** The Cards of the shelf, drawn by the renderer the Site serves them with, from atlas's sample data. */
export async function drawShelf(): Promise<ShelfCard[]> {
  return [
    await drawn("release", release, false),
    await drawn("days", person, false),
    await drawn("years", person, true),
    await drawn("land", land, false),
    await drawn("year", person, true),
    await drawn("age", age(), false),
    await drawn("languages", person, true),
  ];
}
