export type RepositoryRow = {
  repo: string;
  private: boolean;
  count: number;
  on: boolean;
};

export type OwnerGroup = {
  owner: string;
  repositories: (RepositoryRow & { name: string })[];
  count: number;
  on: number;
  private: boolean;
};

/** Most repositories of an owner that stay open in the list when it first shows. */
export const OPEN_FROM = 3;

/** Most repositories of an owner listed without a find field. */
export const FIND_FROM = 8;

const ownerOf = (repo: string): string => repo.split("/")[0] ?? repo;

const nameOf = (repo: string): string => repo.slice(repo.indexOf("/") + 1);

const worked = (r: { count: number }) => (r.count > 0 ? 0 : 1);

const busiest = (a: OwnerGroup, b: OwnerGroup) =>
  worked(a) - worked(b) || b.count - a.count || a.owner.localeCompare(b.owner);

/** The repositories of a Proof of Work by owner, the owner with the most work first, and in each the ones with work first. */
export function groupByOwner(rows: readonly RepositoryRow[]): OwnerGroup[] {
  const by = new Map<string, OwnerGroup>();
  for (const r of rows) {
    const owner = ownerOf(r.repo);
    const group = by.get(owner) ?? {
      owner,
      repositories: [],
      count: 0,
      on: 0,
      private: true,
    };
    group.repositories.push({ ...r, name: nameOf(r.repo) });
    group.count += r.count;
    if (r.on) group.on++;
    if (!r.private) group.private = false;
    by.set(owner, group);
  }
  return [...by.values()]
    .map((g) => ({
      ...g,
      repositories: g.repositories.sort(
        (a, b) => worked(a) - worked(b) || b.count - a.count || a.name.localeCompare(b.name),
      ),
    }))
    .sort(busiest);
}

export const WHOLE = "/*";

/** Whether a repository is left out by the list of what is off: by its own name, or by its owner's. */
export function isOff(off: ReadonlySet<string>, repo: string): boolean {
  const own = repo.toLowerCase();
  if (off.has(own)) return true;
  return off.has(`${ownerOf(own)}${WHOLE}`);
}

/** The list of what is off after some repositories are turned on or off, as short as it can be: an owner all of whose repositories are off is one entry. */
export function offAfter(
  off: ReadonlySet<string>,
  all: readonly string[],
  repos: readonly string[],
  on: boolean,
): string[] {
  const changed = new Set(repos.map((r) => r.toLowerCase()));
  const owners = new Map<string, { total: number; out: string[] }>();
  for (const repo of all.map((r) => r.toLowerCase())) {
    const owner = ownerOf(repo);
    const held = owners.get(owner) ?? { total: 0, out: [] };
    held.total++;
    if (changed.has(repo) ? !on : isOff(off, repo)) held.out.push(repo);
    owners.set(owner, held);
  }
  return [...owners].flatMap(([owner, { total, out }]) =>
    out.length > 1 && out.length === total ? [`${owner}${WHOLE}`] : out,
  );
}

/** The groups with only the repositories whose name holds what is wanted, their count, order, boxes and lock as of those alone. */
export function findIn(groups: readonly OwnerGroup[], wanted: string): OwnerGroup[] {
  const text = wanted.trim().toLowerCase();
  if (!text) return [...groups];
  const found = groups.flatMap((g) => {
    const held = g.repositories.filter((r) => r.repo.toLowerCase().includes(text));
    if (held.length === 0) return [];
    return [
      {
        ...g,
        repositories: held,
        count: held.reduce((n, r) => n + r.count, 0),
        on: held.filter((r) => r.on).length,
        private: held.every((r) => r.private),
      },
    ];
  });
  return found.sort(busiest);
}
