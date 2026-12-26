import type { MyRepository, NeedItem } from "@commitscape/data";

export const SORTS = [
  { value: "visit", label: "Last visit", head: "Last visit first" },
  { value: "change", label: "Last change", head: "Last change first" },
  { value: "name", label: "Name", head: "By name" },
  { value: "commits", label: "Most commits", head: "Most commits first" },
] as const;

export type RepoSort = (typeof SORTS)[number]["value"];

export const sortOf = (value: unknown): RepoSort =>
  SORTS.find((s) => s.value === value)?.value ?? "visit";

const DAY = 86_400;
const RECENT = 30 * DAY;
const SHOWN_AT_LEAST = 8;

const orders: Record<RepoSort, (a: MyRepository, b: MyRepository) => number> = {
  visit: (a, b) =>
    (b.viewedAt ?? 0) - (a.viewedAt ?? 0) || (b.lastCommit ?? 0) - (a.lastCommit ?? 0),
  change: (a, b) => (b.lastCommit ?? 0) - (a.lastCommit ?? 0),
  name: (a, b) => a.name.localeCompare(b.name),
  commits: (a, b) => (b.commits ?? 0) - (a.commits ?? 0),
};

/** Which chip a repository stands under: an account the App reads it through, your own, or elsewhere. */
export function whoseOf(r: MyRepository, login: string | null): string {
  if (!r.sources.includes("installed")) return "elsewhere";
  return r.account.toLowerCase() === login?.toLowerCase() ? "own" : r.account.toLowerCase();
}

/** The chips over the list: all, each account, your own and the ones elsewhere. */
export function whoseChips(
  repos: readonly MyRepository[],
  login: string | null,
): { value: string; label: string }[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const r of repos) {
    const value = whoseOf(r, login);
    const label = value === "own" ? "Your own" : value === "elsewhere" ? "Elsewhere" : r.account;
    counts.set(value, { label, n: (counts.get(value)?.n ?? 0) + 1 });
  }
  const last = (v: string) => (v === "own" ? 1 : v === "elsewhere" ? 2 : 0);
  return [
    { value: "all", label: `All ${repos.length}` },
    ...(counts.size < 2
      ? []
      : [...counts.entries()]
          .sort(([a, x], [b, y]) => last(a) - last(b) || x.label.localeCompare(y.label))
          .map(([value, c]) => ({ value, label: `${c.label} ${c.n}` }))),
  ];
}

export const thingsOf = (r: MyRepository, needs: readonly NeedItem[] | null): NeedItem[] =>
  needs?.filter((n) => n.repo.toLowerCase() === r.id) ?? [];

export const waitingCount = (r: MyRepository, needs: readonly NeedItem[] | null): number =>
  needs ? thingsOf(r, needs).length : r.waiting;

export type Arranged = {
  waiting: MyRepository[];
  shown: MyRepository[];
  rest: MyRepository[];
  left: MyRepository[];
};

/** The repositories as the page lists them: those that wait for you, then the pinned and those opened in the last 30 days, then the rest; with a chip or a name chosen, everything that matches. In an order other than the usual one everything is `shown` in that order, and `waiting` only says which of them wait. */
export function arrange(
  repos: readonly MyRepository[],
  o: {
    needs: readonly NeedItem[] | null;
    login: string | null;
    now: number;
    sort: RepoSort;
    whose: string;
    query: string;
  },
): Arranged {
  const words = o.query.trim().toLowerCase();
  const matching = repos
    .filter(
      (r) =>
        (o.whose === "all" || whoseOf(r, o.login) === o.whose) && (!words || r.id.includes(words)),
    )
    .sort(orders[o.sort]);
  const left = matching.filter((r) => r.left);
  const kept = matching.filter((r) => !r.left);
  const waiting = kept
    .filter((r) => waitingCount(r, o.needs) > 0)
    .sort((a, b) => waitingCount(b, o.needs) - waitingCount(a, o.needs));
  if (o.sort !== "visit") return { waiting, shown: kept, rest: [], left };
  const others = kept.filter((r) => !waiting.includes(r));
  if (words || o.whose !== "all") return { waiting, shown: others, rest: [], left };
  const near = (r: MyRepository) =>
    r.pinned ||
    r.state === "reading" ||
    r.state === "queued" ||
    r.state === "failed" ||
    (r.viewedAt ?? 0) > o.now - RECENT;
  const shown = others.filter(near);
  const rest = others.filter((r) => !near(r));
  while (waiting.length + shown.length < SHOWN_AT_LEAST && rest.length > 0)
    shown.push(rest.shift()!);
  return { waiting, shown, rest, left };
}

export const weeksOfDays = (days: readonly number[]): number[] =>
  Array.from({ length: 52 }, (_, week) => {
    const from = days.length - 364 + week * 7;
    return days.slice(Math.max(0, from), Math.max(0, from + 7)).reduce((a, b) => a + b, 0);
  });
