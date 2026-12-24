import "@tanstack/react-start/server-only";
import { graphql, unanswered, type GraphQL } from "./graphql";
import { SiteError } from "./http";

export const PRS_READ = 4000;
const PAGE = 100;
const PAGES_A_RANGE = 10;
const SPLITS = 2;
const PAGE_SIZES = [PAGE, 25] as const;
const COUNTS_A_REQUEST = 16;
const ROUNDS = 6;
const DAY = 86_400;

export type FoundRepo = {
  nameWithOwner: string;
  isPrivate: boolean;
  stargazerCount: number;
  primaryLanguage: { name: string; color: string | null } | null;
};

export type FoundPull = {
  number: number;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  createdAt: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  repository: FoundRepo;
  baseRefName?: string;
  headRefName?: string;
  headRepository?: { nameWithOwner: string } | null;
};

export const REPO = "nameWithOwner isPrivate stargazerCount primaryLanguage { name color }";

const pageQuery = (first: number) => `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: ${first}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title state createdAt mergedAt additions deletions baseRefName headRefName
        headRepository { nameWithOwner }
        repository { ${REPO} }
      }
    }
  }
}`;

const countsQuery = (n: number) => {
  const each = Array.from({ length: n }, (_, i) => i);
  return `query(${each.map((i) => `$q${i}: String!`).join(", ")}) {
  ${each.map((i) => `c${i}: search(query: $q${i}, type: ISSUE) { issueCount }`).join("\n  ")}
}`;
};

type Page = {
  search: {
    issueCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: (FoundPull | Record<string, never>)[];
  };
};

/** Days as numbers since 1970, both included, and how many pull requests they hold: null when GitHub did not say. */
export type Span = { from: number; to: number; count: number | null };

const isoDay = (d: number) => new Date(d * DAY * 1000).toISOString().slice(0, 10);
const dayAt = (year: number, month: number, date: number) =>
  Date.UTC(year, month, date) / 1000 / DAY;

const pieces = ({ from, to }: Span, n: number): Span[] => {
  const days = to - from + 1;
  const parts = Math.min(days, n);
  return Array.from({ length: parts }, (_, i) => ({
    from: from + Math.floor((i * days) / parts),
    to: from + Math.floor(((i + 1) * days) / parts) - 1,
    count: null,
  })).reverse();
};

/** The ranges to ask for page by page, the newest first: spans that follow one another put together while a page holds them all, until there are `most` pull requests in them. */
export function pagesOf(spans: readonly Span[], most: number): Span[] {
  const out: Span[] = [];
  let had = 0;
  let reached: number | null = null;
  for (const s of [...spans].sort((a, b) => b.from - a.from)) {
    const follows = reached === s.to + 1;
    const last = out.at(-1);
    if (follows || s.count !== 0) reached = s.from;
    if (s.count === 0) continue;
    if (had >= most) break;
    had += s.count ?? 0;
    if (last && follows && last.count !== null && s.count !== null && last.count + s.count <= PAGE)
      out[out.length - 1] = { ...last, from: s.from, count: last.count + s.count };
    else out.push(s);
  }
  return out;
}

/** A person's pull requests by searching date ranges, the newest first, from `since` (seconds) when given, those of the newest up to PRS_READ; only those in public repositories with `open`. How many each quarter holds is asked first, so that every page is asked once and full: a quarter with more than a page is counted again in parts. A range GitHub does not answer for is split in two, twice at most, and then asked for in smaller pages. `total` is how many there are in all, when that is known: when one page holds them, that page is all it asks for. */
export async function searchPrs(
  gh: GraphQL,
  login: string,
  years: number[],
  since?: number,
  open = false,
  total?: number,
): Promise<FoundPull[]> {
  const search = (from: number, to: number) =>
    `author:${login} is:pr ${open ? "is:public " : ""}created:${isoDay(from)}..${isoDay(to)}`;
  const ask = (from: number, to: number, after: string | null, first: number) =>
    graphql<Page>(gh, pageQuery(first), { q: search(from, to), after });
  const pages = async (
    from: number,
    to: number,
    first: number,
  ): Promise<FoundPull[] | "too many"> => {
    const here: FoundPull[] = [];
    let page = await ask(from, to, null, first);
    if (page.search.issueCount > PAGE && to > from) return "too many";
    for (let n = 0; n < PAGES_A_RANGE; n++) {
      here.push(...page.search.nodes.filter((x): x is FoundPull => "number" in x));
      if (!page.search.pageInfo.hasNextPage) break;
      page = await ask(from, to, page.search.pageInfo.endCursor, first);
    }
    return here;
  };
  const range = async (from: number, to: number, splits = SPLITS): Promise<FoundPull[]> => {
    const smaller = to > from && splits > 0;
    let read: FoundPull[] | "too many" | null = null;
    for (const first of smaller ? PAGE_SIZES.slice(0, 1) : PAGE_SIZES) {
      read = await pages(from, to, first).catch((e: unknown) => {
        if (unanswered(e)) return null;
        throw e;
      });
      if (read !== null) break;
    }
    if (read === null && !smaller)
      throw new SiteError(502, "GitHub did not answer for every pull request.");
    if (read !== null && read !== "too many") return read;
    const left = read === null ? splits - 1 : splits;
    const mid = Math.floor((from + to) / 2);
    return (await Promise.all([range(mid + 1, to, left), range(from, mid, left)])).flat();
  };
  const counted = async (spans: Span[]): Promise<Span[]> => {
    const batches = Array.from({ length: Math.ceil(spans.length / COUNTS_A_REQUEST) }, (_, i) =>
      spans.slice(i * COUNTS_A_REQUEST, (i + 1) * COUNTS_A_REQUEST),
    );
    const answers = await Promise.all(
      batches.map(async (batch) => {
        const found = await graphql<Record<string, { issueCount: number } | null>>(
          gh,
          countsQuery(batch.length),
          Object.fromEntries(batch.map((s, i) => [`q${i}`, search(s.from, s.to)])),
        ).catch((e: unknown) => {
          if (unanswered(e)) return {} as Record<string, null>;
          throw e;
        });
        return batch.map((s, i) => ({ ...s, count: found[`c${i}`]?.issueCount ?? null }));
      }),
    );
    return answers.flat();
  };

  const firstDay = Math.floor((since ?? 0) / DAY);
  const wanted = [...new Set(years)].sort((a, b) => b - a);
  const whole: Span[] = [];
  for (const year of wanted) {
    const last = whole.at(-1);
    const from = Math.max(firstDay, dayAt(year, 0, 1));
    if (last && last.from === dayAt(year + 1, 0, 1)) last.from = from;
    else whole.push({ from, to: dayAt(year, 11, 31), count: null });
  }
  if (whole.length === 1 && total !== undefined && total <= PAGE)
    return range(whole[0]!.from, whole[0]!.to);
  const quarters = wanted.flatMap((year) =>
    [9, 6, 3, 0].flatMap((month): Span[] => {
      const from = Math.max(firstDay, dayAt(year, month, 1));
      const to = dayAt(year, month + 3, 1) - 1;
      return from > to ? [] : [{ from, to, count: null }];
    }),
  );
  let spans = await counted(quarters);
  for (let round = 0; round < ROUNDS; round++) {
    const heavy = spans.filter((s) => (s.count ?? 0) > PAGE && s.to > s.from);
    if (heavy.length === 0) break;
    const parts = await counted(
      heavy.flatMap((s) => pieces(s, Math.max(2, Math.ceil(((s.count ?? 0) * 3) / PAGE)))),
    );
    spans = [...spans.filter((s) => !heavy.includes(s)), ...parts];
  }
  return (await Promise.all(pagesOf(spans, PRS_READ).map((s) => range(s.from, s.to)))).flat();
}
