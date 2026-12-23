import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { notFound, redirect } from "@tanstack/react-router";
import {
  key,
  NOT_IN_REPORT,
  type CommitPage,
  type CopiedReport,
  type Copy,
  type DataSource,
  type PullBoard,
  type PullWaits,
  type ReviewPairs,
  type ReviewTrend,
} from "@commitscape/data";
import { toSearch, type GitSource } from "@commitscape/ui";
import { getCopy, getMyCopies } from "#/functions/copies";

export const copyQuery = (id: string) =>
  queryOptions({
    queryKey: ["copy", id],
    queryFn: () => getCopy({ data: { id } }),
    staleTime: 0,
    gcTime: 0,
  });

export const myCopiesQuery = () =>
  queryOptions({ queryKey: ["my-copies"], queryFn: () => getMyCopies(), staleTime: 10_000 });

/** Reads the Copy a link names before its page is drawn: a page that is not found when it opens nothing, and its own address when the one asked names something else. */
export async function loadCopy(
  queryClient: QueryClient,
  id: string,
  at: { pathname: string; searchStr: string },
): Promise<Copy> {
  const copy = await queryClient.fetchQuery(copyQuery(id));
  if (!copy) throw notFound();
  if (decodeURIComponent(at.pathname).replace(/\/$/, "") !== copy.path)
    throw redirect({ href: `${copy.path}${at.searchStr}`, replace: true });
  return copy;
}

async function read<T>(url: string): Promise<T> {
  const answer = await fetch(url);
  if (!answer.ok)
    throw new Error(
      ((await answer.json().catch(() => null)) as { error?: string } | null)?.error ??
        NOT_IN_REPORT,
    );
  return (await answer.json()) as T;
}

const base = (id: string, part: number) => `/api/copies/${id}/${part}`;

/** The Data Source of a Report in a Copy: every answer, any Window or dates, the commits and the Atlas as they were when it was made. Only for the browser. */
export function copySource(id: string, report: CopiedReport): DataSource {
  const root = base(id, report.part);
  return {
    id: `copy:${id}/${report.part}`,
    meta: report.meta,
    ranges: true,
    atlas: `${root}/atlas?v=${report.builtAt}`,
    get: <T,>(path: string, params = {}) =>
      read<T>(`${root}/answer?${new URLSearchParams({ key: key(path, params) })}`),
    commits: (query, cursor) => {
      const search = new URLSearchParams();
      for (const [k, v] of Object.entries({ ...query, cursor }))
        if (v !== undefined && v !== "") search.set(k, String(v));
      return read<CommitPage>(`${root}/commits?${search}`);
    },
  };
}

/** What the Site knew of a copied Report's pull requests when the Copy was made, in the four Windows: who acted next on the open ones, how long each step took and who reviewed whom. Only for the browser. */
export function copyPulls(id: string, report: CopiedReport) {
  const ask = <T,>(name: string, about?: { window: string }) => {
    const search = new URLSearchParams({ name });
    if (about) search.set("ask", JSON.stringify(about));
    return read<T>(`${base(id, report.part)}/git?${search}`);
  };
  return {
    board: () => ask<PullBoard>("pullBoard"),
    waits: (window: "30d" | "90d" | "1y" | "all") => ask<PullWaits>("pullWaits", { window }),
    pairs: (window: "30d" | "90d" | "1y" | "all") => ask<ReviewPairs>("reviewPairs", { window }),
    trend: () => ask<ReviewTrend>("reviewTrend"),
  };
}

const NO_TEXT = "The text of files is not kept with a link. Open the file on GitHub to read it.";
const NOT_LIVE = "Checks and whether it merges are not kept with a link.";

/** The git data of a Report in a Copy, or null when it had none: files, branches, commits, pull requests and issues as they were kept when it was made. Only for the browser. */
export function copyGit(
  copy: { id: string; path: string },
  report: CopiedReport,
): GitSource | null {
  const { git: status, owner, name } = report;
  if (!status) return null;
  const github = `https://github.com/${owner}/${name}`;
  const ask = <T,>(what: string, about?: unknown) => {
    const search = new URLSearchParams({ name: what });
    if (about !== undefined) search.set("ask", JSON.stringify(about));
    return read<T>(`${base(copy.id, report.part)}/git?${search}`);
  };
  return {
    id: `copy:${copy.id}/${report.part}`,
    github,
    status,
    tree: () => ask("tree"),
    coupling: () => ask("coupling"),
    text: () => Promise.reject(new Error(NO_TEXT)),
    history: (path) => ask("history", path),
    lastIn: (path) => ask("last", path),
    story: (path) => ask("story", path),
    log: (path, page) => ask("log", { path, page }),
    commit: (sha) => ask("commit", sha.toLowerCase()),
    blame: () => Promise.reject(new Error(NO_TEXT)),
    branches: () => ask("branches"),
    branch: (index) => ask("branch", index),
    branchInsight: (index) => ask("branchInsight", index),
    branchConflicts: () => ask("branchConflicts"),
    pulls: ({ per: _, ...about }) => ask("pulls", about),
    pull: (number) => ask("pull", number),
    pullStats: (about) => ask("pullStats", about),
    pullWaits: (about) => ask("pullWaits", about),
    pullAuthors: (q) => ask("pullAuthors", q),
    pullLabels: () => ask("pullLabels"),
    pullInsight: (number) => ask("pullInsight", number),
    pullBoard: () => ask("pullBoard"),
    pullWaits: (about) => ask("pullWaits", about),
    pullLive: () => Promise.reject(new Error(NOT_LIVE)),
    reviewPairs: (about) => ask("reviewPairs", about),
    pullGit: (number) => ask("pullGit", number),
    issues: (about) => ask("issues", about),
    issueStats: (about) => ask("issueStats", about),
    issue: (number) => ask("issue", number),
    conversation: (number, part) =>
      part === "talk" ? (
        <p className="type-body-14 text-secondary">
          The conversation is not kept with a link.{" "}
          <a href={`${github}/pull/${number}`} className="underline">
            Read it on GitHub
          </a>
          .
        </p>
      ) : null,
    rawUrl: () => github,
    href: (change) => {
      const search = new URLSearchParams();
      for (const [k, value] of Object.entries(toSearch({ ...change })))
        if (value !== undefined) search.set(k, String(value));
      return `${copy.path}?${search}`;
    },
  };
}
