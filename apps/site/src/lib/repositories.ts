import type { DashboardRepo } from "#/server/dashboard";

export type RepoRow = DashboardRepo;

export type RepoGroup = {
  account: string;
  title: string;
  manage: string | null;
  repos: RepoRow[];
};

const HOUR = 3600;
const DAY = 86_400;

/** The repositories a person can open, grouped by the account the App reads them through with the viewer's own first, then those they only opened, committed to or pinned; kept to one account and to names or descriptions with `query` in them; each group lists the read ones newest first, then the rest by their last push. */
export function groupRepositories(
  repos: readonly RepoRow[],
  accounts: readonly { account: string; manage: string }[],
  login: string | null,
  account: string,
  query: string,
): RepoGroup[] {
  const words = query.trim().toLowerCase();
  const own = login?.toLowerCase() ?? null;
  const order = [...accounts].sort(
    (a, b) => Number(b.account.toLowerCase() === own) - Number(a.account.toLowerCase() === own),
  );
  const sorted = (rs: RepoRow[]) =>
    rs
      .filter(
        (r) =>
          !words ||
          r.name.toLowerCase().includes(words) ||
          (r.description ?? "").toLowerCase().includes(words),
      )
      .sort(
        (x, y) =>
          Number(y.builtAt !== null) - Number(x.builtAt !== null) ||
          (y.builtAt ?? 0) - (x.builtAt ?? 0) ||
          (y.pushedAt ?? 0) - (x.pushedAt ?? 0),
      );
  const installed = (r: RepoRow) => r.sources.includes("installed");
  return [
    ...order
      .filter((a) => account === "all" || a.account.toLowerCase() === account)
      .map((a) => ({
        account: a.account,
        title: a.account.toLowerCase() === own ? `${a.account}, your account` : a.account,
        manage: a.manage as string | null,
        repos: sorted(repos.filter((r) => installed(r) && r.account === a.account)),
      })),
    ...(account === "all"
      ? [
          {
            account: "",
            title: "Opened, committed to or pinned",
            manage: null,
            repos: sorted(repos.filter((r) => !installed(r))),
          },
        ]
      : []),
  ].filter((g) => g.repos.length > 0);
}

/** How long ago a push was, in GitHub's short words: 2h, 1d, 2w, 7mo or 1y ago. */
export function pushAgo(at: number, now = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(0, now - at);
  if (s < HOUR) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < DAY) return `${Math.round(s / HOUR)}h ago`;
  if (s < 7 * DAY) return `${Math.round(s / DAY)}d ago`;
  if (s < 30 * DAY) return `${Math.round(s / (7 * DAY))}w ago`;
  if (s < 365 * DAY) return `${Math.max(1, Math.round(s / (30 * DAY)))}mo ago`;
  return `${Math.round(s / (365 * DAY))}y ago`;
}

function builtWords(at: number, now: number): string {
  const s = Math.max(0, now - at);
  if (s < HOUR) return "Built just now";
  if (s < DAY) return `Built ${Math.round(s / HOUR)}h ago`;
  const days = Math.floor(s / DAY);
  if (days === 1) return "Built yesterday";
  if (days < 14) return `Built ${days} days ago`;
  if (days < 60) return `Built ${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `Built ${Math.round(days / 30)} months ago`;
  const years = Math.round(days / 365);
  return `Built ${years} ${years === 1 ? "year" : "years"} ago`;
}

/** What a repository's Report badge says, with a note beside it: "pushed since" when its last push is newer than its Report. */
export function reportWords(
  r: Pick<RepoRow, "report" | "builtAt" | "pushedAt" | "progress">,
  now = Math.floor(Date.now() / 1000),
): { badge: string; note: string | null; stale: boolean } {
  switch (r.report) {
    case "building":
      return { badge: `Building ${Math.round(r.progress ?? 0)}%`, note: null, stale: false };
    case "queued":
      return { badge: "Queued", note: "Waiting for a Builder", stale: false };
    case "none":
      return { badge: "Not built", note: null, stale: false };
    case "built": {
      const stale = r.pushedAt !== null && r.builtAt !== null && r.pushedAt > r.builtAt;
      return {
        badge: builtWords(r.builtAt ?? now, now),
        note: stale ? "pushed since" : null,
        stale,
      };
    }
  }
}

const wordsOf = (name: string) => name.split(/[-_.]+/).filter((word) => word.length > 2);

function startShared(a: string, b: string): number {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return at;
}

/** The repositories a person can open whose names are near the one they asked for, nearest first. */
export function closeRepositories<R extends Pick<RepoRow, "owner" | "name" | "gone">>(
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
