import type { OrgRow, PersonCommits, PersonRef } from "@commitscape/data";

export type Worker = {
  key: string;
  login: string | null;
  name: string;
  total: number;
  repos: number;
};

export type Worked = { key: string; name: string; total: number };

export type Matrix = {
  people: Worker[];
  repos: Worked[];
  counts: number[][];
  morePeople: number;
  moreRepos: number;
};

export const MATRIX_PEOPLE = 20;

export const MATRIX_REPOS = 24;

const plain = (text: string) => text.trim().toLowerCase();

function sum(list: PersonCommits[], key: (p: PersonRef) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const { person, commits } of list)
    out.set(key(person), (out.get(key(person)) ?? 0) + commits);
  return out;
}

/** People against repositories, counting each one's commits in the last 90 days from every row's people and Maintainers. A person is the same across repositories by login, else by name: a name without a login joins the one login that name goes with, when there is exactly one. The busiest people and repositories are kept, with how many were left out. */
export function whoWorksWhere(
  rows: OrgRow[],
  limits: { people?: number; repos?: number } = {},
): Matrix {
  const lists = rows.map((r) => ({
    row: r,
    people: r.people,
    maintainers: r.vitals?.maintainers ?? [],
  }));
  const logins = new Map<string, Set<string>>();
  for (const l of lists)
    for (const { person } of [...l.people, ...l.maintainers])
      if (person.login)
        logins.set(
          plain(person.name),
          (logins.get(plain(person.name)) ?? new Set()).add(person.login.toLowerCase()),
        );
  const key = (p: PersonRef): string => {
    if (p.login) return `@${p.login.toLowerCase()}`;
    const known = logins.get(plain(p.name));
    return known?.size === 1 ? `@${[...known][0]}` : `~${plain(p.name)}`;
  };
  const shown = new Map<string, { login: string | null; name: string }>();
  for (const l of lists)
    for (const { person } of [...l.people, ...l.maintainers]) {
      const k = key(person);
      const was = shown.get(k);
      if (!was || (person.login && !was.login))
        shown.set(k, { login: person.login, name: person.name });
    }
  const perRow = lists.map((l) => {
    const from = sum(l.people, key);
    const kept = sum(l.maintainers, key);
    for (const [k, n] of kept) from.set(k, Math.max(from.get(k) ?? 0, n));
    for (const [k, n] of from) if (n <= 0) from.delete(k);
    return from;
  });
  const totals = new Map<string, { total: number; repos: number }>();
  for (const counts of perRow)
    for (const [k, n] of counts) {
      const t = totals.get(k) ?? { total: 0, repos: 0 };
      totals.set(k, { total: t.total + n, repos: t.repos + 1 });
    }
  const everyone = [...totals]
    .map(([k, t]): Worker => ({
      key: k,
      login: shown.get(k)?.login ?? null,
      name: shown.get(k)?.name ?? k.slice(1),
      total: t.total,
      repos: t.repos,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const people = everyone.slice(0, limits.people ?? MATRIX_PEOPLE);
  const repoTotals = rows
    .map((r, i) => ({
      i,
      key: r.remote ?? r.name,
      name: r.name,
      total: [...(perRow[i] ?? new Map<string, number>()).values()].reduce((a, b) => a + b, 0),
    }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const repos = repoTotals.slice(0, limits.repos ?? MATRIX_REPOS);
  const counts = people.map((p) => repos.map((r) => perRow[r.i]?.get(p.key) ?? 0));
  return {
    people,
    repos: repos.map(({ key: k, name, total }) => ({ key: k, name, total })),
    counts,
    morePeople: everyone.length - people.length,
    moreRepos: repoTotals.length - repos.length,
  };
}
