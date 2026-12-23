import "@tanstack/react-start/server-only";
import {
  key,
  type Dependencies,
  type NeedItem,
  type NeedPull,
  type Needs,
  type Risk,
  type Severity,
  type Vitals,
} from "@commitscape/data";
import {
  ASKED_FIELDS,
  askedOf,
  CHECK_CONTEXTS,
  checkCountsOf,
  now,
  type AskedOf,
  type CheckContexts,
} from "@commitscape/server";
import { graphql, type GraphQL } from "./graphql";

export type { NeedItem, Needs };

type Pull = AskedOf & {
  number?: number;
  title?: string;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
  isDraft?: boolean;
  reviewDecision?: string | null;
  repository?: { nameWithOwner?: string; isPrivate?: boolean };
  author?: { login?: string } | null;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  head?: {
    nodes?: ({
      commit?: {
        committedDate?: string | null;
        statusCheckRollup?: { state?: string; contexts?: CheckContexts } | null;
      };
    } | null)[];
  } | null;
  latestReviews?: {
    nodes?: ({
      state?: string;
      submittedAt?: string | null;
      author?: { login?: string } | null;
    } | null)[];
  };
};

export type NeedsAnswer = {
  requested?: { nodes?: (Pull | null)[] } | null;
  mine?: { nodes?: (Pull | null)[] } | null;
};

const PULL_FIELDS = `number title url createdAt updatedAt isDraft additions deletions changedFiles
  repository { nameWithOwner isPrivate } author { login }
  head: commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state ${CHECK_CONTEXTS} } } } }
  latestReviews(first: 10) { nodes { state submittedAt author { login } } }`;

export const NEEDS_QUERY = `query($r: String!, $m: String!) {
  requested: search(query: $r, type: ISSUE, first: 30) { nodes { ... on PullRequest { ${PULL_FIELDS} ${ASKED_FIELDS} } } }
  mine: search(query: $m, type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PULL_FIELDS} reviewDecision } } }
}`;

const seconds = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
};

const WANTED: Record<NeedPull["kind"], string | null> = {
  review: null,
  changes: "CHANGES_REQUESTED",
  approved: "APPROVED",
  checks: null,
};

/** What GitHub says waits on a person: pull requests that ask for their review, since they were last asked, and their own open ones that were asked for changes, whose checks failed or that were approved. */
export function needsFromGitHub(answer: NeedsAnswer, login: string): NeedItem[] {
  const me = login.toLowerCase();
  const out: NeedItem[] = [];
  const found = (p: Pull | null, kind: NeedPull["kind"]) => {
    if (!p?.number || !p.repository?.nameWithOwner || p.isDraft) return;
    const repo = p.repository.nameWithOwner;
    const reviews = (p.latestReviews?.nodes ?? [])
      .filter((r) => r && r.author?.login?.toLowerCase() !== me)
      .sort((a, b) => seconds(b?.submittedAt) - seconds(a?.submittedAt));
    const commit = p.head?.nodes?.[0]?.commit;
    const by = kind === "review" ? undefined : reviews.find((r) => r?.state === WANTED[kind]);
    const asked = kind === "review" ? askedOf(p).find((a) => a.login === me)?.at : null;
    out.push({
      kind,
      key: `${kind}:${repo.toLowerCase()}#${p.number}`,
      repo,
      private: p.repository.isPrivate,
      number: p.number,
      title: p.title ?? "",
      url: p.url ?? "",
      who: kind === "review" ? (p.author?.login ?? null) : (by?.author?.login ?? null),
      at:
        kind === "review"
          ? (asked ?? seconds(p.createdAt ?? p.updatedAt))
          : seconds((kind === "checks" ? commit?.committedDate : by?.submittedAt) ?? p.updatedAt),
      files: p.changedFiles ?? null,
      additions: p.additions ?? null,
      deletions: p.deletions ?? null,
      checks: checkCountsOf(commit?.statusCheckRollup?.contexts),
      approvers: reviews.flatMap((r) =>
        r?.state === "APPROVED" && r.author?.login ? [r.author.login] : [],
      ),
    });
  };
  for (const p of answer.requested?.nodes ?? []) found(p, "review");
  for (const p of answer.mine?.nodes ?? []) {
    const state = p?.head?.nodes?.[0]?.commit?.statusCheckRollup?.state;
    if (p?.reviewDecision === "CHANGES_REQUESTED") found(p, "changes");
    else if (state === "FAILURE" || state === "ERROR") found(p, "checks");
    else if (p?.reviewDecision === "APPROVED") found(p, "approved");
  }
  return out;
}

/** What a repository's Report says waits on a person: its vulnerable dependencies when they are one of its Maintainers, and Hotspots they work in whose main owner is Gone. */
export function needsFromReport(
  repo: string,
  login: string,
  report: { vitals: Vitals | null; deps: Dependencies | null; risk: Risk | null },
): NeedItem[] {
  const me = login.toLowerCase();
  const out: NeedItem[] = [];
  const maintains = (report.vitals?.maintainers ?? []).some(
    (m) => m.person.login?.toLowerCase() === me,
  );
  if (maintains)
    for (const d of report.deps?.packages ?? []) {
      if (d.vulns.length === 0) continue;
      const worst =
        d.vulns
          .map((v) => v.severity)
          .sort((a, b) => SEVERITY.indexOf(a) - SEVERITY.indexOf(b))[0] ?? "unknown";
      const fixed = d.vulns.map((v) => v.fixed).find((f) => !!f) ?? null;
      const known = d.vulns.flatMap((v) => (typeof v.published === "number" ? [v.published] : []));
      out.push({
        kind: "vulnerable",
        key: `vulnerable:${repo.toLowerCase()}:${d.ecosystem}/${d.name}@${d.resolved ?? d.wanted}`,
        repo,
        name: d.name,
        ecosystem: d.ecosystem,
        version: d.resolved ?? d.wanted,
        severity: worst,
        fixed,
        advisories: d.vulns.length,
        at: known.length > 0 ? Math.max(...known) : null,
      });
    }
  for (const h of report.risk?.hotspots ?? []) {
    if (h.owner?.state !== "gone") continue;
    if (h.owner.person.login?.toLowerCase() === me) continue;
    const yours = h.owners.find((o) => o.person.login?.toLowerCase() === me)?.commits ?? 0;
    if (yours === 0) continue;
    out.push({
      kind: "hotspot",
      key: `hotspot:${repo.toLowerCase()}:${h.path}`,
      repo,
      path: h.path,
      owner: h.owner.person.name,
      ownerLast: h.owner.last_commit,
      yours,
      commits: h.owners.reduce((s, o) => s + o.commits, 0),
      at: h.owner.last_commit,
    });
  }
  return out;
}

const SEVERITY: Severity[] = ["critical", "high", "medium", "low", "unknown"];

function rank(item: NeedItem): number {
  switch (item.kind) {
    case "vulnerable":
      return item.severity === "critical"
        ? 0
        : item.severity === "high"
          ? 3
          : 5 + SEVERITY.indexOf(item.severity);
    case "review":
      return 1;
    case "changes":
      return 2;
    case "checks":
      return 2;
    case "hotspot":
      return 4;
    case "approved":
      return 10;
  }
}

/** Most pressing first: critical vulnerabilities, then review requests and changes asked of you, oldest first, then high vulnerabilities, then Hotspots without an owner. */
export function ordered(items: NeedItem[]): NeedItem[] {
  const age = (i: NeedItem) => (i.kind === "vulnerable" || i.kind === "hotspot" ? 0 : i.at);
  return [...items].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      age(a) - age(b) ||
      (b.kind === "hotspot" && a.kind === "hotspot" ? b.yours - a.yours : 0),
  );
}

export const NEEDS_REPOS = 30;
const REPOS_AT_ONCE = 6;
export const KEPT_FOR = 86_400;

const VITALS = key("/api/vitals", {});
const DEPS = key("/api/deps", {});
const RISK = key("/api/risk", { window: "1y" });

export type NeedsDeps = {
  gh: GraphQL | null;
  read: (owner: string, name: string, key: string) => Promise<unknown>;
  kept?: () => Promise<{ items: NeedItem[]; at: number } | null>;
  keep?: (items: NeedItem[], at: number) => Promise<void>;
  marks?: () => Promise<Map<string, number>>;
  leftOut?: ReadonlySet<string>;
};

async function fromGitHub(
  deps: NeedsDeps,
  login: string,
): Promise<{ items: NeedItem[]; state: Needs["github"]; at: number | null }> {
  if (!deps.gh) return { items: [], state: "not_asked", at: null };
  try {
    const answer = await graphql<NeedsAnswer>(deps.gh, NEEDS_QUERY, {
      r: `is:pr is:open archived:false review-requested:${login}`,
      m: `is:pr is:open archived:false author:${login}`,
    });
    const items = needsFromGitHub(answer, login);
    const at = now();
    await deps.keep?.(items, at).catch(() => undefined);
    return { items, state: "read", at };
  } catch {
    const kept = await deps.kept?.().catch(() => null);
    return kept
      ? { items: kept.items, state: "kept", at: kept.at }
      : { items: [], state: "failed", at: null };
  }
}

/** One list of what waits on a person across their repositories, most pressing first, without what they marked done since it began to wait; each part fails on its own, and when GitHub does not answer the last list it gave, a day old at most, stands. */
export async function needsOf(
  deps: NeedsDeps,
  login: string,
  repos: readonly string[],
): Promise<Needs> {
  const asked = [...new Set(repos.map((r) => r.toLowerCase()))].slice(0, NEEDS_REPOS);
  const failed: string[] = [];
  const next = [...asked];
  const reports: NeedItem[] = [];
  const reading = async () => {
    for (let id = next.shift(); id !== undefined; id = next.shift()) {
      const [owner = "", name = ""] = id.split("/");
      const soft = (k: string) => deps.read(owner, name, k).catch(() => undefined);
      const [vitals, depsAnswer, risk] = await Promise.all([soft(VITALS), soft(DEPS), soft(RISK)]);
      if (vitals === undefined && depsAnswer === undefined && risk === undefined)
        failed.push(`${owner}/${name}`);
      const usable = <T>(v: unknown) =>
        v && typeof v === "object" && !("gathering" in v) ? (v as T) : null;
      reports.push(
        ...needsFromReport(`${owner}/${name}`, login, {
          vitals: usable<Vitals>(vitals),
          deps: usable<Dependencies>(depsAnswer),
          risk: usable<Risk>(risk),
        }),
      );
    }
  };
  const [gh, marks] = await Promise.all([
    fromGitHub(deps, login),
    deps.marks?.() ?? Promise.resolve(new Map<string, number>()),
    Promise.all(Array.from({ length: REPOS_AT_ONCE }, reading)),
  ]);
  const waiting = [...gh.items, ...reports].filter((i) => !deps.leftOut?.has(i.repo.toLowerCase()));
  const open = waiting.filter((i) => {
    const mark = marks.get(i.key);
    return mark === undefined || (i.at ?? 0) > mark;
  });
  return {
    items: ordered(open),
    done: waiting.length - open.length,
    github: gh.state,
    checkedAt: gh.at,
    repos: asked,
    failed,
  };
}
