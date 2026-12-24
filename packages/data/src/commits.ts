import { base64url, unbase64url } from "./share";
import type { DataSource } from "./source";
import type { CommitList, PersonRef, ReleaseCommits } from "./types";

export const UNKNOWN_PERSON = 0xffffffff;
export const COMMIT_PAGE = 50;
export const COMMIT_PAGE_MAX = 200;

export type CommitQuery = {
  q?: string;
  person?: number;
  kind?: number;
  scope?: string;
  from?: number;
  to?: number;
  since?: number;
  until?: number;
  weekday?: number;
  hour?: number;
  merges?: 0 | 1;
  mainline?: 0 | 1;
  under?: string;
  limit?: number;
};

const DAY = 86_400;

/** The weekday, Monday as 0, and the hour a commit was made on its author's own clock. */
export function localTime(
  at: number,
  offset: number,
): { day: number; weekday: number; hour: number } {
  const local = at + offset * 60;
  const day = Math.floor(local / DAY);
  return { day, weekday: (((day + 3) % 7) + 7) % 7, hour: Math.floor((local - day * DAY) / 3600) };
}

export type CommitRow = {
  sha: string;
  at: number;
  landed: number;
  offset: number;
  personId: number;
  subject: string;
  kind: number;
  merge: boolean;
  mainline: boolean;
  files: number;
  added: number | null;
  removed: number | null;
  scope?: string | null;
};

export type CommitPage = {
  link: string | null;
  lines: boolean;
  kinds: string[];
  all: number;
  people: Record<string, PersonRef>;
  rows: CommitRow[];
  next: string | null;
  total: number | null;
};

export type Query = {
  text: string;
  person?: number;
  from?: number;
  to?: number;
  kind?: number;
  scope?: string;
  since?: number;
  until?: number;
  /** The Report clock's offset in minutes, which `since` and `until` are days on. */
  clock?: number;
  weekday?: number;
  hour?: number;
  merges?: 0 | 1;
  mainline?: 0 | 1;
};

export type Prepared = {
  subjects: string[];
  who: string[];
  person: number[];
  times: number[];
  landed: number[];
  offsets: number[];
  merge: boolean[];
  mainline: boolean[];
  kind: number[];
  scope: (number | null)[];
  scopes: string[];
  ids: string[];
};

export type Finder = { run(q: Query): Promise<Int32Array> };

export const wordsOf = (text: string | undefined): string[] =>
  (text ?? "").toLowerCase().split(/\s+/).filter(Boolean);

export const pageLimit = (limit: number | undefined): number =>
  limit === undefined || !Number.isFinite(limit)
    ? COMMIT_PAGE
    : Math.min(COMMIT_PAGE_MAX, Math.max(1, Math.floor(limit)));

export const cursorOf = (seq: number): string => base64url(new TextEncoder().encode(String(seq)));

const KEYSET = /^(-?[0-9a-z]{1,12})\.([0-9a-f]{40,64})$/;

/** The cursor of the page after a commit: its time and sha, so the next page starts below it however many commits came before. */
export const afterCommit = (at: number, sha: string): string => `${at.toString(36)}.${sha}`;

/** The commit a cursor from `afterCommit` names, or null when it is not one. */
export function afterOf(cursor: string | null | undefined): { at: number; sha: string } | null {
  const m = cursor ? KEYSET.exec(cursor) : null;
  if (!m) return null;
  const at = Number.parseInt(m[1] ?? "", 36);
  return Number.isSafeInteger(at) && (m[2] ?? "").length % 2 === 0 ? { at, sha: m[2] ?? "" } : null;
}

/** The position a cursor stands for, or null when there is none or it is not one. */
export function seqOf(cursor: string | null | undefined): number | null {
  if (!cursor) return null;
  const bytes = unbase64url(cursor);
  const text = bytes ? new TextDecoder().decode(bytes) : "";
  return /^\d{1,10}$/.test(text) ? Number(text) : null;
}

export function prepare(
  list: Pick<
    CommitList,
    "subjects" | "people" | "person" | "times" | "offsets" | "merge" | "kind"
  > &
    Partial<Pick<CommitList, "landed" | "mainline" | "scope" | "scopes" | "ids">>,
): Prepared {
  const who = list.people.map((p) =>
    [p.person.name, p.person.login ?? "", ...p.emails].join(" ").toLowerCase(),
  );
  return {
    subjects: list.subjects.map((s) => s.toLowerCase()),
    who,
    person: list.person,
    times: list.times,
    landed: list.landed ?? list.times,
    offsets: list.offsets,
    merge: list.merge,
    mainline: list.mainline ?? [],
    kind: list.kind,
    scope: list.scope ?? [],
    scopes: list.scopes ?? [],
    ids: list.ids ?? [],
  };
}

/** The positions of the commits that match: every word in the subject, in who made it or starting the commit's hash, and every filter (the scope in any case). */
export function search(p: Prepared, q: Query): Int32Array {
  const words = wordsOf(q.text);
  const hashes = words.map((w) => /^[0-9a-f]{7,64}$/.test(w));
  const scope = q.scope === undefined ? undefined : p.scopes.indexOf(q.scope.toLowerCase());
  const out = new Int32Array(p.subjects.length);
  let n = 0;
  for (let i = 0; i < p.subjects.length; i++) {
    if (q.person !== undefined && p.person[i] !== q.person) continue;
    if (q.kind !== undefined && p.kind[i] !== q.kind) continue;
    if (scope !== undefined && (scope === -1 || p.scope[i] !== scope)) continue;
    const t = p.times[i] ?? 0;
    if (q.from !== undefined && t < q.from) continue;
    if (q.to !== undefined && t > q.to) continue;
    if (q.merges === 0 && p.merge[i]) continue;
    if (q.mainline !== undefined && (p.mainline[i] ?? true) !== (q.mainline === 1)) continue;
    if (q.since !== undefined || q.until !== undefined) {
      const { day } = localTime(p.landed[i] ?? t, q.clock ?? 0);
      if (q.since !== undefined && day < q.since) continue;
      if (q.until !== undefined && day > q.until) continue;
    }
    if (q.weekday !== undefined || q.hour !== undefined) {
      const local = localTime(t, p.offsets[i] ?? 0);
      if (q.weekday !== undefined && local.weekday !== q.weekday) continue;
      if (q.hour !== undefined && local.hour !== q.hour) continue;
    }
    if (words.length > 0) {
      const subject = p.subjects[i] ?? "";
      const who = p.who[p.person[i] ?? -1] ?? "";
      const id = p.ids[i] ?? "";
      let all = true;
      for (const [k, w] of words.entries()) {
        if (!subject.includes(w) && !who.includes(w) && !(hashes[k] && id.startsWith(w))) {
          all = false;
          break;
        }
      }
      if (!all) continue;
    }
    out[n++] = i;
  }
  return out.slice(0, n);
}

function after(found: Int32Array, seq: number): number {
  let lo = 0;
  let hi = found.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((found[mid] ?? 0) <= seq) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Pages through a Commit List held in memory, the way the Site pages through its rows. */
export function listPager(
  list: Omit<CommitList, "landed"> & { landed?: number[] },
  finder?: Finder,
  clock = 0,
): (query: CommitQuery, cursor?: string) => Promise<CommitPage> {
  let own = finder ?? null;
  const found = new Map<string, Promise<Int32Array>>();
  return async (query, cursor) => {
    const person =
      query.person === undefined
        ? undefined
        : list.people.findIndex((p) => p.person.id === query.person);
    const q: Query = {
      text: wordsOf(query.q).join(" "),
      person: person === -1 ? -2 : person,
      kind: query.kind,
      scope: query.scope,
      from: query.from,
      to: query.to,
      since: query.since,
      until: query.until,
      clock,
      weekday: query.weekday,
      hour: query.hour,
      merges: query.merges,
      mainline: query.mainline,
    };
    const k = JSON.stringify(q);
    let rows = found.get(k);
    if (!rows) {
      if (!own) {
        const prepared = prepare(list);
        own = { run: async (x) => search(prepared, x) };
      }
      rows = own.run(q);
      if (found.size >= 8) found.delete(found.keys().next().value ?? "");
      found.set(k, rows);
    }
    const matched = await rows;
    const seq = seqOf(cursor);
    const start = seq === null ? 0 : after(matched, seq);
    const limit = pageLimit(query.limit);
    const page = Array.from(matched.subarray(start, start + limit));
    const people: Record<string, PersonRef> = {};
    const out = page.map((i): CommitRow => {
      const who = list.people[list.person[i] ?? 0]?.person;
      if (who) people[who.id] = who;
      return {
        sha: list.ids[i] ?? "",
        at: list.times[i] ?? 0,
        landed: list.landed?.[i] ?? list.times[i] ?? 0,
        offset: list.offsets[i] ?? 0,
        personId: who?.id ?? UNKNOWN_PERSON,
        subject: list.subjects[i] ?? "",
        kind: list.kind[i] ?? 0,
        merge: list.merge[i] ?? false,
        mainline: list.mainline?.[i] ?? true,
        files: list.files[i] ?? 0,
        added: list.added[i] ?? null,
        removed: list.removed[i] ?? null,
        scope: list.scopes?.[list.scope?.[i] ?? -1] ?? null,
      };
    });
    const last = page.at(-1);
    return {
      link: list.link,
      lines: list.lines,
      kinds: list.kinds,
      all: list.ids.length,
      people,
      rows: out,
      next: last !== undefined && start + limit < matched.length ? cursorOf(last) : null,
      total: seq === null ? matched.length : null,
    };
  };
}

export const RELEASE_COMMITS = "/api/release/commits";

/** A page of the commits one release brought, read from `/api/release/commits` (its tag and base) and shaped as the Commit List's pages are; the cursor is the offset of the next page. */
export async function releasePage(
  source: Pick<DataSource, "get">,
  release: { tag: string; base?: string },
  cursor?: string,
  limit = COMMIT_PAGE_MAX,
): Promise<CommitPage> {
  const offset = Number(cursor ?? 0) || 0;
  const r = await source.get<ReleaseCommits>(RELEASE_COMMITS, {
    tag: release.tag,
    base: release.base,
    list: "commits",
    top: limit,
    offset,
  });
  const total = r.lists.commits?.total ?? r.commits.length;
  const next = offset + r.commits.length;
  return {
    link: r.link,
    lines: r.lines,
    kinds: r.kinds,
    all: total,
    people: Object.fromEntries(r.people.map((p) => [String(p.id), p])),
    rows: r.commits.map((c) => ({
      sha: c.sha,
      at: c.at,
      landed: c.landed,
      offset: c.offset,
      personId: c.person,
      subject: c.subject,
      kind: c.kind,
      merge: false,
      mainline: c.mainline,
      files: c.files,
      added: c.added,
      removed: c.removed,
      scope: c.scope,
    })),
    next: r.commits.length > 0 && next < total ? String(next) : null,
    total,
  };
}
