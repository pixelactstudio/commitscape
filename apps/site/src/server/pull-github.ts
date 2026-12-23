import "@tanstack/react-start/server-only";
import {
  cachedGet,
  type Cached,
} from "@commitscape/server";
import type { PullFile, PullFileNote, PullFiles, PullHeader, PullLabel } from "@commitscape/data";
import { TOKEN_LOST } from "#/lib/token-lost";
import { apiOf, GITHUB_TTL } from "./github";
import { SiteError } from "./http";
import { allow, type Limit } from "./limits";
import type { Deps, Row, Viewer } from "./repos";

export const UNREAD_LIMIT: Limit = { action: "unread-pull", max: 120, seconds: 3600 };
export const LINES_LIMIT: Limit = { action: "github-lines", max: 300, seconds: 3600 };
export const MANY_LINES =
  "You have read the lines of many pull requests and branches this hour. Try again later.";
export const FILES_PAGE = 30;
export const FILES_MAX = 3000;
const NOTES_PAGES = 3;
const NOTES_PAGE = 100;
const LONG_TTL = 6 * 3600;

type Gh = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const who = (v: unknown): string | null =>
  typeof (v as Gh | null)?.login === "string" ? ((v as Gh).login as string) : null;
const seconds = (v: unknown): number | null => {
  const at = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / 1000) : null;
};

export type GitHubReader = {
  signedIn: boolean;
  person: string | null;
  get: <T>(path: string, ttl: number) => Promise<Cached<T>>;
};

/** What reads a repository's pull requests from GitHub for this visitor: a signed-in person's own token, kept for them alone; for someone signed out, on a public repository only and only when `lend` is set, the Site's own token within a limit for their address. Null when there is nothing to read with. */
export async function readerFor(
  deps: Deps,
  viewer: Viewer,
  row: Row,
  lend: boolean,
): Promise<GitHubReader | null> {
  const session = await viewer.session();
  const base = `${apiOf(deps.github)}/repos/${row.owner}/${row.name}`;
  const make = (token: string, scope: string | undefined, signedIn: boolean): GitHubReader => ({
    signedIn,
    person: scope ?? null,
    get: <T>(path: string, ttl: number) =>
      cachedGet<T>(deps.db, {
        url: `${base}${path}`,
        token,
        ...(scope ? { scope } : {}),
        ttl,
        fetcher: deps.github.fetcher,
      }),
  });
  if (session) {
    const token = await viewer.token();
    if (!token) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
    return make(token, `user:${session.userId}`, true);
  }
  if (!lend || row.isPrivate || !deps.github.token) return null;
  if (!(await allow(deps.db, UNREAD_LIMIT, viewer.address)))
    throw new SiteError(429, "Too many pull requests were asked for just now. Try again later.");
  return make(deps.github.token, undefined, false);
}

/** Counts one read of whole answers with lines against the person who reads, and throws a 429 with words for them when they have read `LINES_LIMIT.max` in the hour; a reader of no person is not counted. */
export async function spendLines(deps: Deps, reader: GitHubReader): Promise<void> {
  if (reader.person && !(await allow(deps.db, LINES_LIMIT, reader.person)))
    throw new SiteError(429, MANY_LINES);
}

const refused = (status: number): SiteError | null =>
  status === 404
    ? new SiteError(404, "No such pull request.")
    : status === 401 || status === 403
      ? new SiteError(502, "GitHub did not let this token read this pull request.")
      : status < 200 || status >= 300
        ? new SiteError(502, "GitHub could not be asked just now. Try again in a moment.")
        : null;

const labelsOf = (v: unknown): PullLabel[] =>
  (Array.isArray(v) ? (v as Gh[]) : []).map((l) => ({
    name: text(l.name),
    colour: text(l.color).replace(/^#/, ""),
  }));

/** A pull request nobody has read yet, from GitHub as it is now: what a list shows of it, with no reviews and nothing of the git data. A number that is not a pull request is a 404. */
export async function unreadPull(
  deps: Deps,
  viewer: Viewer,
  row: Row,
  number: number,
): Promise<PullHeader> {
  const reader = await readerFor(deps, viewer, row, true);
  if (!reader) throw new SiteError(404, "No such pull request.");
  const got = await reader.get<Gh>(`/pulls/${number}`, GITHUB_TTL.pull);
  const failed = refused(got.status);
  if (failed) throw failed;
  const p = got.body;
  if (!p || typeof p.number !== "number") throw new SiteError(404, "No such pull request.");
  const head = (p.head ?? {}) as Gh;
  const base = (p.base ?? {}) as Gh;
  const headRepo = (head.repo ?? null) as Gh | null;
  const merged = p.merged === true || typeof p.merged_at === "string";
  const owner = who(headRepo?.owner)?.toLowerCase() ?? null;
  const fork =
    headRepo !== null && text(headRepo.full_name).toLowerCase() !== `${row.owner}/${row.name}`.toLowerCase();
  return {
    number: p.number,
    title: text(p.title).slice(0, 300),
    state: merged ? "merged" : p.state === "open" ? "open" : "closed",
    author: who(p.user)?.toLowerCase() ?? null,
    createdAt: seconds(p.created_at) ?? 0,
    mergedAt: seconds(p.merged_at),
    closedAt: seconds(p.closed_at),
    updatedAt: seconds(p.updated_at) ?? 0,
    additions: count(p.additions),
    deletions: count(p.deletions),
    changedFiles: typeof p.changed_files === "number" ? p.changed_files : null,
    commits: typeof p.commits === "number" ? p.commits : null,
    comments: typeof p.comments === "number" ? p.comments : null,
    draft: p.draft === true,
    head: text(head.ref) || null,
    headOwner: owner,
    fork,
    base: text(base.ref) || null,
    labels: labelsOf(p.labels),
    decision: null,
    mergedBy: who(p.merged_by)?.toLowerCase() ?? null,
    mergeCommit: typeof p.merge_commit_sha === "string" ? p.merge_commit_sha : null,
    reviewers: [],
    reviewStates: [],
    firstReviewAt: null,
    reviews: [],
    git: false,
    closes: [],
    checks: null,
    headSha: typeof head.sha === "string" ? head.sha : null,
  };
}

const STATUS: Record<string, PullFile["status"]> = {
  added: "added",
  removed: "removed",
  renamed: "renamed",
};

const fileOf = (f: Gh): PullFile => ({
  path: text(f.filename),
  old: typeof f.previous_filename === "string" ? f.previous_filename : null,
  status: STATUS[text(f.status)] ?? "modified",
  added: count(f.additions),
  removed: count(f.deletions),
  patch: typeof f.patch === "string" && f.patch !== "" ? f.patch : null,
});

const noteOf = (n: Gh): PullFileNote => ({
  id: count(n.id),
  replyTo: typeof n.in_reply_to_id === "number" ? n.in_reply_to_id : null,
  path: text(n.path),
  line:
    typeof n.line === "number"
      ? n.line
      : typeof n.original_line === "number"
        ? n.original_line
        : null,
  side: text(n.side) === "LEFT" ? "old" : "new",
  login: who(n.user),
  at: text(n.created_at),
  body: text(n.body),
  url: text(n.html_url),
});

/** The files a pull request changes with their patches, `FILES_PAGE` a page, read from GitHub with the signed-in person's own token and kept for them (a closed pull request for hours, an open one for minutes). The first page comes with the review comments that sit on lines of the diff. Someone signed out gets none of it, and is told so. */
export async function pullFiles(
  deps: Deps,
  viewer: Viewer,
  row: Row,
  number: number,
  page: number,
  state: string | null,
  total: number | null,
): Promise<PullFiles> {
  const reader = await readerFor(deps, viewer, row, false);
  if (!reader) return { read: false, files: [], total, page, more: false, notes: [] };
  await spendLines(deps, reader);
  const ttl = state === "OPEN" || state === null ? GITHUB_TTL.pull : LONG_TTL;
  const noteList = async (n: number) => {
    const got = await reader.get<Gh[]>(
      `/pulls/${number}/comments?per_page=${NOTES_PAGE}&page=${n}`,
      ttl,
    );
    return got.status >= 200 && got.status < 300 && Array.isArray(got.body) ? got.body : [];
  };
  const [files, firstNotes] = await Promise.all([
    reader.get<Gh[]>(`/pulls/${number}/files?per_page=${FILES_PAGE}&page=${page}`, ttl),
    page === 1 ? noteList(1) : Promise.resolve([] as Gh[]),
  ]);
  const failed = refused(files.status);
  if (failed) throw failed;
  const list = Array.isArray(files.body) ? files.body : [];
  const raw = [...firstNotes];
  for (let n = 2; n <= NOTES_PAGES && raw.length === (n - 1) * NOTES_PAGE; n++)
    raw.push(...(await noteList(n)));
  const notes = raw.map(noteOf);
  const seen = (page - 1) * FILES_PAGE + list.length;
  return {
    read: true,
    files: list.map(fileOf),
    total,
    page,
    more: list.length === FILES_PAGE && seen < Math.min(total ?? FILES_MAX, FILES_MAX),
    notes: notes.filter((n) => n.path !== ""),
  };
}
