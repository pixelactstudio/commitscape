import type { DashboardRepo } from "#/server/dashboard";

const wordsOf = (name: string) => name.split(/[-_.]+/).filter((word) => word.length > 2);

function startShared(a: string, b: string): number {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return at;
}

/** The repositories a person can open whose names are near the one they asked for, nearest first. */
export function closeRepositories<R extends Pick<DashboardRepo, "owner" | "name" | "gone">>(
  repos: readonly R[],
  owner: string,
  name: string,
  limit = 3,
): R[] {
  const asked = name.toLowerCase();
  const parts = wordsOf(asked);
  const address = `${owner}/${name}`.toLowerCase();
  return repos
    .filter((r) => !r.gone && `${r.owner}/${r.name}`.toLowerCase() !== address)
    .map((r) => {
      const other = r.name.toLowerCase();
      const words = wordsOf(other).filter((word) => parts.includes(word)).length;
      const start = startShared(asked, other);
      const near = other === asked ? 8 : words * 2 + (start >= 4 ? start / 4 : 0);
      const theirs = r.owner.toLowerCase() === owner.toLowerCase() ? 1 : 0;
      return { repo: r, score: near > 0 ? near + theirs : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.repo);
}
