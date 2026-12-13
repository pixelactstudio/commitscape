import "@tanstack/react-start/server-only";
import { key, type Dependencies, type Risk, type Severity, type Vitals } from "@commitscape/data";
import { graphql, type GraphQL } from "./graphql";

export type NeedItem =
  | {
      kind: "review";
      repo: string;
      number: number;
      title: string;
      url: string;
      who: string | null;
      at: number;
    }
  | {
      kind: "changes";
      repo: string;
      number: number;
      title: string;
      url: string;
      who: string | null;
      at: number;
    }
  | {
      kind: "approved";
      repo: string;
      number: number;
      title: string;
      url: string;
      who: string | null;
      at: number;
    }
  | {
      kind: "vulnerable";
      repo: string;
      name: string;
      ecosystem: string;
      version: string | null;
      severity: Severity;
      fixed: string | null;
      advisories: number;
    }
  | {
      kind: "hotspot";
      repo: string;
      path: string;
      owner: string;
      ownerLast: number | null;
      yours: number;
      commits: number;
    };

export type Needs = {
  items: NeedItem[];
  github: "read" | "failed" | "not_asked";
  repos: string[];
  failed: string[];
};

type Pull = {
  number?: number;
  title?: string;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
  isDraft?: boolean;
  reviewDecision?: string | null;
  repository?: { nameWithOwner?: string };
  author?: { login?: string } | null;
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

export const NEEDS_QUERY = `query($r: String!, $m: String!) {
  requested: search(query: $r, type: ISSUE, first: 30) { nodes { ... on PullRequest { number title url createdAt updatedAt isDraft repository { nameWithOwner } author { login } } } }
  mine: search(query: $m, type: ISSUE, first: 50) { nodes { ... on PullRequest { number title url updatedAt isDraft reviewDecision repository { nameWithOwner } latestReviews(first: 10) { nodes { state submittedAt author { login } } } } } }
}`;

const seconds = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
};

/** What GitHub says waits on a person: pull requests that ask for their review, and reviews on their own open pull requests that ask for changes or approve them. */
export function needsFromGitHub(answer: NeedsAnswer, login: string): NeedItem[] {
  const me = login.toLowerCase();
  const out: NeedItem[] = [];
  for (const p of answer.requested?.nodes ?? []) {
    if (!p?.number || !p.repository?.nameWithOwner || p.isDraft) continue;
    out.push({
      kind: "review",
      repo: p.repository.nameWithOwner,
      number: p.number,
      title: p.title ?? "",
      url: p.url ?? "",
      who: p.author?.login ?? null,
      at: seconds(p.updatedAt ?? p.createdAt),
    });
  }
  for (const p of answer.mine?.nodes ?? []) {
    if (!p?.number || !p.repository?.nameWithOwner || p.isDraft) continue;
    const reviews = (p.latestReviews?.nodes ?? []).filter(
      (r) => r && r.author?.login?.toLowerCase() !== me,
    );
    const decision = p.reviewDecision ?? null;
    const wanted =
      decision === "CHANGES_REQUESTED"
        ? "CHANGES_REQUESTED"
        : decision === "APPROVED"
          ? "APPROVED"
          : null;
    if (!wanted) continue;
    const by = reviews
      .filter((r) => r?.state === wanted)
      .sort((a, b) => seconds(b?.submittedAt) - seconds(a?.submittedAt))[0];
    out.push({
      kind: wanted === "APPROVED" ? "approved" : "changes",
      repo: p.repository.nameWithOwner,
      number: p.number,
      title: p.title ?? "",
      url: p.url ?? "",
      who: by?.author?.login ?? null,
      at: seconds(by?.submittedAt ?? p.updatedAt),
    });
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
      out.push({
        kind: "vulnerable",
        repo,
        name: d.name,
        ecosystem: d.ecosystem,
        version: d.resolved ?? d.wanted,
        severity: worst,
        fixed,
        advisories: d.vulns.length,
      });
    }
  for (const h of report.risk?.hotspots ?? []) {
    if (h.owner?.state !== "gone") continue;
    if (h.owner.person.login?.toLowerCase() === me) continue;
    const yours = h.owners.find((o) => o.person.login?.toLowerCase() === me)?.commits ?? 0;
    if (yours === 0) continue;
    out.push({
      kind: "hotspot",
      repo,
      path: h.path,
      owner: h.owner.person.name,
      ownerLast: h.owner.last_commit,
      yours,
      commits: h.owners.reduce((s, o) => s + o.commits, 0),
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
    case "hotspot":
      return 4;
    case "approved":
      return 10;
  }
}

/** Most pressing first: critical vulnerabilities, then review requests and changes asked of you, oldest first, then high vulnerabilities, then Hotspots without an owner. */
export function ordered(items: NeedItem[]): NeedItem[] {
  const age = (i: NeedItem) => ("at" in i ? i.at : 0);
  return [...items].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      age(a) - age(b) ||
      (b.kind === "hotspot" && a.kind === "hotspot" ? b.yours - a.yours : 0),
  );
}

export const NEEDS_REPOS = 12;

const VITALS = key("/api/vitals", {});
const DEPS = key("/api/deps", {});
const RISK = key("/api/risk", { window: "1y" });

export type NeedsDeps = {
  gh: GraphQL | null;
  read: (owner: string, name: string, key: string) => Promise<unknown>;
};

/** One list of what waits on a person across their repositories, most pressing first; each part fails on its own. */
export async function needsOf(
  deps: NeedsDeps,
  login: string,
  repos: readonly string[],
): Promise<Needs> {
  const asked = [...new Set(repos.map((r) => r.toLowerCase()))].slice(0, NEEDS_REPOS);
  const failed: string[] = [];
  const fromGitHub = deps.gh
    ? graphql<NeedsAnswer>(deps.gh, NEEDS_QUERY, {
        r: `is:pr is:open archived:false review-requested:${login}`,
        m: `is:pr is:open archived:false author:${login}`,
      })
        .then((a) => ({ items: needsFromGitHub(a, login), state: "read" as const }))
        .catch(() => ({ items: [] as NeedItem[], state: "failed" as const }))
    : Promise.resolve({ items: [] as NeedItem[], state: "not_asked" as const });
  const fromReports = Promise.all(
    asked.map(async (id) => {
      const [owner = "", name = ""] = id.split("/");
      const soft = (k: string) => deps.read(owner, name, k).catch(() => undefined);
      const [vitals, depsAnswer, risk] = await Promise.all([soft(VITALS), soft(DEPS), soft(RISK)]);
      if (vitals === undefined && depsAnswer === undefined && risk === undefined)
        failed.push(`${owner}/${name}`);
      const usable = <T>(v: unknown) =>
        v && typeof v === "object" && !("gathering" in v) ? (v as T) : null;
      return needsFromReport(`${owner}/${name}`, login, {
        vitals: usable<Vitals>(vitals),
        deps: usable<Dependencies>(depsAnswer),
        risk: usable<Risk>(risk),
      });
    }),
  );
  const [gh, reports] = await Promise.all([fromGitHub, fromReports]);
  return {
    items: ordered([...gh.items, ...reports.flat()]),
    github: gh.state,
    repos: asked,
    failed,
  };
}
