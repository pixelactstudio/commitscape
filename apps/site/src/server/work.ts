import "@tanstack/react-start/server-only";
import { eq } from "drizzle-orm";
import {
  inFilter,
  isLogin,
  periodFault,
  type Work,
  type WorkGate,
  type WorkItem,
  type WorkUnread,
} from "@commitscape/data";
import { closedAmong, notAgain, noteSeenClosed, schema } from "@commitscape/server";
import { graphql, type GraphQL } from "./graphql";
import { SiteError } from "./http";
import { isHidden } from "./people";
import { TOKEN_LOST } from "#/lib/token-lost";
import type { ProfileDeps, ProfileViewer } from "./profiles";

const { profiles } = schema;

const DAY = 86_400_000;
const KEPT_FOR = 10 * 60_000;
const PAST_KEPT_FOR = 6 * 3_600_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FILTER = /^[A-Za-z0-9-]{1,39}(\/[A-Za-z0-9_.-]{1,100})?$/;
const SEARCH_CAP = 1000;
const REPOSITORY_CAP = 100;
const PR_PAGE = 50;
const PAGE = 50;
const ASKED = 100;
const BATCH = 10;
const LEAST = 10;
const SPLITS = 24;
const LATE = 31;
const WINDOW = 100;
const AT_ONCE = 4;
const SOON = 4_000;
const AGAIN_AFTER = 60_000;
export const SITE_BUDGET = 60;

export type WorkAsk = { from: string; to: string; filter?: string | null };

type Pr = {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  additions: number;
  deletions: number;
  mergeCommit?: { oid: string } | null;
  repository: { nameWithOwner: string; isPrivate: boolean };
};
type Search = {
  issueCount: number;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: (Pr | Record<string, never>)[];
};
type Contribution = {
  repository: { nameWithOwner: string; isPrivate: boolean };
  contributions: { totalCount: number };
};
type Contributions = {
  user: {
    id: string;
    contributionsCollection: { commitContributionsByRepository: Contribution[] };
  } | null;
};
type Commit = {
  oid: string;
  messageHeadline: string;
  authoredDate: string;
  url: string;
  additions: number;
  deletions: number;
};
type History = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Commit[] };
type Repository = { defaultBranchRef: { target: { history?: History } | null } | null } | null;
type Place = { repo: string; private: boolean; commits: number };
type Run = <T>(task: () => Promise<T>) => Promise<T>;

const PR_FIELDS = `issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { number title url mergedAt additions deletions mergeCommit { oid } repository { nameWithOwner isPrivate } } }`;
const CONTRIBUTIONS = `user(login: $login) { id contributionsCollection(from: $from, to: $to) { commitContributionsByRepository(maxRepositories: ${REPOSITORY_CAP}) { repository { nameWithOwner isPrivate } contributions { totalCount } } } }`;
const REPOSITORIES = `query($login: String!, $from: DateTime!, $to: DateTime!) { ${CONTRIBUTIONS} }`;
const PRS = `query($q: String!, $first: Int!, $after: String) { search(query: $q, type: ISSUE, first: $first, after: $after) { ${PR_FIELDS} } }`;
const PRIVATE = `query($after: String) { viewer { login repositories(first: 100, after: $after, privacy: PRIVATE, ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) { pageInfo { hasNextPage endCursor } nodes { nameWithOwner pushedAt } } } }`;

type Private = {
  viewer: {
    login: string;
    repositories: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: { nameWithOwner: string; pushedAt: string | null }[];
    };
  };
};

/** The period and filter asked for, checked: dates as YYYY-MM-DD, at most a year apart, and an organisation or owner/repository. */
export function checkAsk(ask: WorkAsk): Required<WorkAsk> {
  if (!DATE.test(ask.from) || !DATE.test(ask.to))
    throw new SiteError(400, "Dates are written YYYY-MM-DD.");
  const fault = periodFault(ask.from, ask.to);
  if (fault) throw new SiteError(400, fault);
  const filter = ask.filter?.trim() || null;
  if (filter && !FILTER.test(filter))
    throw new SiteError(
      400,
      "Filter by an organisation, like acme, or a repository, like acme/rocket.",
    );
  return { from: ask.from, to: ask.to, filter };
}

/** The commits that repeat a merged pull request listed beside them: the one GitHub made when it merged it, or by its subject, the "(#123)" a squash merge ends with or "Merge pull request #123". */
export function repeats(prs: WorkItem[], commit: WorkItem): boolean {
  const here = prs.filter((p) => p.repo.toLowerCase() === commit.repo.toLowerCase());
  if (commit.sha && here.some((p) => p.sha === commit.sha)) return true;
  const n =
    /\(#(\d+)\)$/.exec(commit.title)?.[1] ?? /^Merge pull request #(\d+)\b/.exec(commit.title)?.[1];
  return !!n && here.some((p) => p.number === Number(n));
}

const shift = (day: string, by: number) =>
  new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);
const daysIn = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
const middle = (from: string, to: string) => shift(from, Math.floor((daysIn(from, to) - 1) / 2));
const range = (from: string, to: string) => ({ from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` });

function limit(count: number): Run {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (active >= count) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

const prItem = (n: Pr): WorkItem => ({
  kind: "pr",
  repo: n.repository.nameWithOwner,
  private: n.repository.isPrivate,
  title: n.title,
  url: n.url,
  at: n.mergedAt,
  number: n.number,
  sha: n.mergeCommit?.oid ?? null,
  additions: n.additions,
  deletions: n.deletions,
});

type Gaps = { unread: WorkUnread[]; splits: number; answered: boolean; error: unknown };
type Reader = { gh: GraphQL; run: Run; gaps: Gaps };

const tokenLost = (e: unknown) => e instanceof SiteError && e.status === 401;
const tooSlow = (e: unknown) => !(e instanceof SiteError) || e.status === 502 || e.status === 504;
const less = (gaps: Gaps, e: unknown) => tooSlow(e) && gaps.splits++ < SPLITS;

function miss(gaps: Gaps, what: WorkUnread, e: unknown) {
  if (tokenLost(e)) throw e;
  gaps.error = e;
  gaps.unread.push(what);
}

async function searchPage(
  { gh, run, gaps }: Reader,
  q: string,
  after: string | null,
  first: number,
): Promise<Search> {
  const answer = await run(() => graphql<{ search: Search }>(gh, PRS, { q, after, first }));
  gaps.answered = true;
  return answer.search;
}

/** A span's merged pull requests, page after page, each handed over as it comes; when GitHub will not answer, less is asked, and what is still not answered is noted. Answers the days that hold more than GitHub lists. */
async function prsIn(
  r: Reader,
  q: (from: string, to: string) => string,
  from: string,
  to: string,
  take: (items: WorkItem[]) => void,
  head: Search | null = null,
): Promise<string[]> {
  const halves = async () => {
    const mid = middle(from, to);
    const [a, b] = await Promise.all([
      prsIn(r, q, from, mid, take),
      prsIn(r, q, shift(mid, 1), to, take),
    ]);
    return [...a, ...b];
  };
  let page = head;
  let after: string | null = null;
  let size = PR_PAGE;
  let asked = head ? PR_PAGE : 0;
  for (;;) {
    if (!page) {
      try {
        page = await searchPage(r, q(from, to), after, size);
        asked += size;
      } catch (e) {
        if (less(r.gaps, e)) {
          if (after === null && from < to) return halves();
          if (size > LEAST) {
            size = Math.ceil(size / 2);
            continue;
          }
        }
        miss(r.gaps, { kind: "prs", repo: null, private: false }, e);
        return [];
      }
    }
    if (after === null && page.issueCount > SEARCH_CAP && from < to) return halves();
    take(page.nodes.flatMap((n) => ("number" in n ? [prItem(n as Pr)] : [])));
    if (!page.pageInfo.hasNextPage || asked >= SEARCH_CAP)
      return page.issueCount > SEARCH_CAP ? [from] : [];
    after = page.pageInfo.endCursor;
    page = null;
  }
}

async function placesIn(
  r: Reader,
  login: string,
  from: string,
  to: string,
  gate: (known: Place[]) => Promise<void>,
): Promise<{ id: string | null; places: Map<string, Place>; capped: string[] }> {
  const halves = async () => {
    const mid = middle(from, to);
    const [a, b] = await Promise.all([
      placesIn(r, login, from, mid, gate),
      placesIn(r, login, shift(mid, 1), to, gate),
    ]);
    for (const [repo, p] of b.places) {
      const had = a.places.get(repo);
      if (had) had.commits += p.commits;
      else a.places.set(repo, p);
    }
    return { id: a.id ?? b.id, places: a.places, capped: [...a.capped, ...b.capped] };
  };
  let answer: Contributions;
  try {
    answer = await r.run(() =>
      graphql<Contributions>(r.gh, REPOSITORIES, { login, ...range(from, to) }),
    );
    r.gaps.answered = true;
  } catch (e) {
    if (from < to && less(r.gaps, e)) return halves();
    miss(r.gaps, { kind: "commits", repo: null, private: false }, e);
    return { id: null, places: new Map(), capped: [] };
  }
  if (!answer.user) return { id: null, places: new Map(), capped: [] };
  const list = answer.user.contributionsCollection.commitContributionsByRepository;
  const places = new Map(
    list.map((c) => [
      c.repository.nameWithOwner,
      {
        repo: c.repository.nameWithOwner,
        private: c.repository.isPrivate,
        commits: c.contributions.totalCount,
      },
    ]),
  );
  if ((list.length >= REPOSITORY_CAP || daysIn(from, to) > 365) && from < to) {
    await gate([...places.values()]);
    return halves();
  }
  return { id: answer.user.id, places, capped: list.length >= REPOSITORY_CAP ? [from] : [] };
}

/** The private repositories pushed to since the period began, when the token is the person's own: GitHub leaves them out of the contributions it lists, even to their owner. */
async function privatePlaces(gh: GraphQL, run: Run, login: string, from: string): Promise<Place[]> {
  const out: Place[] = [];
  let after: string | null = null;
  for (let page = 0; page < 5; page++) {
    const answer: Private = await run(() => graphql<Private>(gh, PRIVATE, { after }, 0));
    if (answer.viewer.login.toLowerCase() !== login.toLowerCase()) return [];
    const { nodes, pageInfo } = answer.viewer.repositories;
    for (const r of nodes)
      if (r.pushedAt && r.pushedAt.slice(0, 10) >= from)
        out.push({ repo: r.nameWithOwner, private: true, commits: 1 });
    if (!pageInfo.hasNextPage || nodes.some((r) => !r.pushedAt || r.pushedAt.slice(0, 10) < from))
      return out;
    after = pageInfo.endCursor;
  }
  return out;
}

/** The stretches of days a repository's commits are read in, each about WINDOW commits, so a busy repository is read in parallel. */
export function windowsOf(
  place: Place,
  from: string,
  to: string,
): { since: string; until: string; commits: number }[] {
  const days = daysIn(from, to);
  const count = Math.min(days, Math.max(1, Math.ceil(place.commits / WINDOW)));
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor((i * days) / count);
    const end = Math.floor(((i + 1) * days) / count) - 1;
    return {
      since: shift(from, start),
      until: shift(from, end),
      commits: Math.ceil(place.commits / count),
    };
  });
}

/** Cursors in the requests they are asked in: at most BATCH repositories and ASKED commits each. */
function batchesOf<T extends { left: number; size: number }>(list: T[]): T[][] {
  const out: T[][] = [];
  let asked = 0;
  for (const c of list) {
    const size = Math.min(c.size, Math.max(1, c.left));
    const last = out.at(-1);
    if (last && last.length < BATCH && asked + size <= ASKED) {
      last.push(c);
      asked += size;
    } else {
      out.push([c]);
      asked = size;
    }
  }
  return out;
}

/** How many requests reading every commit takes: each round asks for the next page of as many stretches at once as hold ASKED commits. */
export function commitRequests(places: Place[], from: string, to: string): number {
  let pending = [...places]
    .sort((a, b) => b.commits - a.commits)
    .flatMap((p) => windowsOf(p, from, to).map((w) => ({ left: w.commits, size: PAGE })));
  let requests = 0;
  while (pending.length > 0) {
    requests += batchesOf(pending).length;
    pending = pending.map((c) => ({ ...c, left: c.left - c.size })).filter((c) => c.left > 0);
  }
  return requests;
}

/** How many requests reading every merged pull request takes beyond the first page: the pages, and the halves a range over 1,000 is split into. */
export function prRequests(prs: number): number {
  if (prs <= SEARCH_CAP) return Math.max(0, Math.ceil(prs / PR_PAGE) - 1);
  const parts = 2 ** Math.ceil(Math.log2(prs / SEARCH_CAP));
  return parts - 2 + parts * Math.ceil(prs / parts / PR_PAGE);
}

type Cursor = {
  place: Place;
  since: string;
  until: string;
  after: string | null;
  left: number;
  size: number;
};

async function historyOf(gh: GraphQL, id: string, batch: Cursor[]): Promise<(History | null)[]> {
  const declared = batch
    .map(
      (_, i) =>
        `$o${i}: String!, $n${i}: String!, $s${i}: GitTimestamp!, $u${i}: GitTimestamp!, $f${i}: Int!, $a${i}: String`,
    )
    .join(", ");
  const fields = batch
    .map(
      (_, i) =>
        `r${i}: repository(owner: $o${i}, name: $n${i}) { defaultBranchRef { target { ... on Commit { history(author: { id: $id }, since: $s${i}, until: $u${i}, first: $f${i}, after: $a${i}) { pageInfo { hasNextPage endCursor } nodes { oid messageHeadline authoredDate url additions deletions } } } } } }`,
    )
    .join(" ");
  const variables: Record<string, unknown> = { id };
  batch.forEach((c, i) => {
    const [owner, name] = c.place.repo.split("/");
    Object.assign(variables, {
      [`o${i}`]: owner,
      [`n${i}`]: name,
      [`s${i}`]: `${c.since}T00:00:00Z`,
      [`u${i}`]: `${c.until}T23:59:59Z`,
      [`f${i}`]: c.size,
      [`a${i}`]: c.after,
    });
  });
  const data = await graphql<Record<string, Repository>>(
    gh,
    `query($id: ID!, ${declared}) { ${fields} }`,
    variables,
  );
  return batch.map((_, i) => data[`r${i}`]?.defaultBranchRef?.target?.history ?? null);
}

/** One batch of histories; when GitHub will not answer, fewer repositories and then smaller pages are asked, and a repository still not answered is noted and left out. */
async function steady(r: Reader, id: string, batch: Cursor[]): Promise<(History | null)[]> {
  try {
    const histories = await r.run(() => historyOf(r.gh, id, batch));
    r.gaps.answered = true;
    return histories;
  } catch (e) {
    if (less(r.gaps, e)) {
      if (batch.length > 1) {
        const half = Math.ceil(batch.length / 2);
        return (
          await Promise.all([steady(r, id, batch.slice(0, half)), steady(r, id, batch.slice(half))])
        ).flat();
      }
      const [one] = batch;
      if (one && one.size > LEAST) {
        one.size = Math.ceil(one.size / 2);
        return steady(r, id, batch);
      }
    }
    for (const c of batch)
      miss(r.gaps, { kind: "commits", repo: c.place.repo, private: c.place.private }, e);
    return batch.map(() => null);
  }
}

async function commitsIn(
  r: Reader,
  id: string,
  places: Place[],
  from: string,
  to: string,
  take: (items: WorkItem[]) => void,
): Promise<void> {
  let pending: Cursor[] = places.flatMap((place) =>
    windowsOf(place, from, to).map((w, i, all) => ({
      place,
      since: w.since,
      until: i === all.length - 1 ? shift(w.until, LATE) : w.until,
      after: null,
      left: w.commits,
      size: PAGE,
    })),
  );
  while (pending.length > 0) {
    const rounds = await Promise.all(
      batchesOf(pending).map(async (batch) => {
        const histories = await steady(r, id, batch);
        return batch.flatMap((cursor, i): Cursor[] => {
          const history = histories[i];
          if (!history) return [];
          take(
            history.nodes.flatMap((c): WorkItem[] => {
              const day = c.authoredDate.slice(0, 10);
              if (day < from || day > to) return [];
              return [
                {
                  kind: "commit",
                  repo: cursor.place.repo,
                  private: cursor.place.private,
                  title: c.messageHeadline.slice(0, 200),
                  url: c.url,
                  at: c.authoredDate,
                  number: null,
                  sha: c.oid,
                  additions: c.additions,
                  deletions: c.deletions,
                },
              ];
            }),
          );
          if (!history.pageInfo.hasNextPage) return [];
          return [
            {
              ...cursor,
              after: history.pageInfo.endCursor,
              left: Math.max(0, cursor.left - cursor.size),
            },
          ];
        });
      }),
    );
    pending = rounds.flat();
  }
}

export class WorkGateError extends SiteError {
  readonly gate: WorkGate;
  constructor(gate: WorkGate) {
    super(
      401,
      `Reading this period takes ${gate.atLeast ? "at least" : "about"} ${gate.requests} GitHub requests, more than the Site's shared allowance gives one read. Sign in with GitHub to read it with your own.`,
      { code: gate.gate, gate },
    );
    this.gate = gate;
  }
}

const kept = new Map<string, { at: number; work: Work }>();
const gates = new Map<string, { at: number; gate: WorkGate }>();
type Running = { done: Promise<Work>; soFar: () => Work };
const reading = new Map<string, Running>();
const failures = new Map<string, { at: number; error: unknown }>();

function keep<T>(store: Map<string, { at: number } & T>, key: string, value: T) {
  store.set(key, { at: Date.now(), ...value });
  if (store.size > 500) store.delete(store.keys().next().value as string);
}

async function stillOpen(deps: ProfileDeps, work: Work): Promise<Work> {
  if (work.scope === "self") return work;
  const names = [...new Set(work.items.map((i) => i.repo))];
  const closed = await closedAmong(
    deps.db,
    names.map((name) => ({ name, githubId: null })),
    work.at,
  );
  return closed.size === 0
    ? work
    : { ...work, items: work.items.filter((i) => !closed.has(i.repo.toLowerCase())) };
}

/** A Proof of Work kept from before, or the read now making it, after every check of who may ask. One that GitHub left holes in is kept a minute, or not at all with `again`. */
async function readsOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  asked: WorkAsk,
  again: boolean,
): Promise<{ key: string; work: Work } | { key: string; running: Running }> {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  const ask = checkAsk(asked);
  const who = await viewer.login().catch(() => null);
  const mine = who?.toLowerCase() === login.toLowerCase();
  if (!mine && (await isHidden(deps, login)))
    throw new SiteError(
      404,
      "This person has chosen to stay out, so their Proof of Work is hidden.",
    );
  const scope = mine ? "self" : "public";
  const own = await viewer.token().catch(() => null);
  const member = (await viewer.member?.().catch(() => false)) ?? false;
  if (member && !own) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  const key = `${login.toLowerCase()}:${scope}:${ask.from}:${ask.to}:${ask.filter ?? ""}`;
  const past = ask.to < shift(new Date().toISOString().slice(0, 10), -2);
  const fresh = Date.now() - (past ? PAST_KEPT_FOR : KEPT_FOR);
  const usable = (entry: { at: number; work: Work } | undefined) =>
    entry &&
    entry.at > (entry.work.capped.unread ? (again ? Infinity : Date.now() - AGAIN_AFTER) : fresh)
      ? entry.work
      : null;
  const hit = usable(kept.get(key));
  if (hit) return { key, work: await stillOpen(deps, hit) };
  const whole = ask.filter
    ? usable(kept.get(`${login.toLowerCase()}:${scope}:${ask.from}:${ask.to}:`))
    : null;
  if (whole)
    return {
      key,
      work: await stillOpen(deps, {
        ...whole,
        filter: ask.filter,
        items: whole.items.filter((i) => inFilter(i, ask.filter)),
      }),
    };
  const refused = own ? undefined : gates.get(key);
  if (refused && refused.at > fresh)
    throw new WorkGateError({ ...refused.gate, signedIn: who !== null });
  const already = reading.get(key);
  if (already) return { key, running: already };
  const failed = failures.get(key);
  failures.delete(key);
  if (failed && !again && failed.at > Date.now() - AGAIN_AFTER) throw failed.error;
  const read = readWork(deps, own, who !== null, login, ask, scope);
  const running: Running = {
    soFar: read.soFar,
    done: read.done.then(
      (work) => {
        reading.delete(key);
        keep(kept, key, { work });
        return work;
      },
      (e: unknown) => {
        reading.delete(key);
        if (e instanceof WorkGateError) keep(gates, key, { gate: e.gate });
        else keep(failures, key, { error: e });
        throw e;
      },
    ),
  };
  running.done.catch(() => {});
  reading.set(key, running);
  return { key, running };
}

/** Everything a person shipped in a period: merged pull requests and commits, their private work only for themselves. Someone signed in reads with their own GitHub token only; for someone signed out a read costing more than SITE_BUDGET requests under the Site's token is refused with a WorkGateError. */
export async function workOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  asked: WorkAsk,
): Promise<Work> {
  const read = await readsOf(deps, viewer, login, asked, false);
  return "work" in read ? read.work : read.running.done;
}

/** `workOf` for a page that waits: after `soon` milliseconds it is answered with what is read so far, marked `reading`, while the read goes on. */
export async function workSoFar(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  asked: WorkAsk,
  { again = false, soon = SOON }: { again?: boolean; soon?: number } = {},
): Promise<Work> {
  const read = await readsOf(deps, viewer, login, asked, again);
  if ("work" in read) return read.work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<null>((go) => (timer = setTimeout(() => go(null), soon)));
  try {
    const whole = await Promise.race([read.running.done, waited]);
    if (!whole) notAgain();
    return whole ?? read.running.soFar();
  } catch (e) {
    failures.delete(read.key);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function readWork(
  deps: ProfileDeps,
  own: string | null,
  signedIn: boolean,
  login: string,
  ask: Required<WorkAsk>,
  scope: "self" | "public",
): Running {
  const gh: GraphQL = {
    api: deps.github.api,
    token: own ?? deps.github.token ?? null,
    fetcher: deps.github.fetcher,
    count: { requests: 0 },
    cache: own ? undefined : { db: deps.db, scope: "public" },
  };
  const r: Reader = {
    gh,
    run: limit(AT_ONCE),
    gaps: { unread: [], splits: 0, answered: false, error: null },
  };
  const narrow = ask.filter
    ? ask.filter.includes("/")
      ? ` repo:${ask.filter}`
      : ` org:${ask.filter}`
    : "";
  const q = (a: string, b: string) => `author:${login} is:pr is:merged merged:${a}..${b}${narrow}`;
  const shown = (i: { private: boolean }) => scope === "self" || !i.private;
  const started = Math.floor(Date.now() / 1000);
  const prs: WorkItem[] = [];
  const commits = new Map<string, WorkItem>();
  const rank = new Map<string, number>();
  const capped = { prDays: [] as string[], repositoryDays: [] as string[] };
  let name: string | null = null;
  let open = false;
  const work = (): Work => ({
    login,
    name,
    ...ask,
    items: open
      ? [
          ...prs.filter(shown).sort((x, y) => (x.at < y.at ? 1 : -1)),
          ...[...commits.values()]
            .filter((c) => !repeats(prs, c))
            .sort(
              (a, b) =>
                (rank.get(a.repo) ?? 0) - (rank.get(b.repo) ?? 0) || b.at.localeCompare(a.at),
            ),
        ]
      : [],
    scope,
    shared: null,
    capped: r.gaps.unread.length > 0 ? { ...capped, unread: [...r.gaps.unread] } : { ...capped },
    at: started,
  });
  const run = async (): Promise<Work> => {
    const [row] = await deps.db
      .select({ identity: profiles.identity })
      .from(profiles)
      .where(eq(profiles.login, login.toLowerCase()));
    name = row ? ((JSON.parse(row.identity) as { name: string | null }).name ?? null) : null;
    const head = searchPage(r, q(ask.from, ask.to), null, PR_PAGE).catch(() => null);
    const within = async (places: Place[], more: number, atLeast: boolean) => {
      const count = (await head)?.issueCount ?? 0;
      const gate: WorkGate = {
        gate: "sign_in_for_work",
        login,
        from: ask.from,
        to: ask.to,
        filter: ask.filter,
        prs: count,
        commits: places.reduce((n, p) => n + p.commits, 0),
        requests:
          (gh.count?.requests ?? 0) +
          more +
          commitRequests(places, ask.from, ask.to) +
          prRequests(count),
        budget: SITE_BUDGET,
        atLeast,
        signedIn,
        repositories: places.map(({ repo, private: p, commits }) => ({
          repo,
          private: p,
          commits,
        })),
      };
      if (!own && gate.requests > SITE_BUDGET) throw new WorkGateError(gate);
    };
    const wanted = (places: Iterable<Place>) =>
      [...places].filter(
        (p) => shown(p) && inFilter({ repo: p.repo }, ask.filter) && p.commits > 0,
      );
    const seen = new Map<string, Place>();
    const found = await placesIn(r, login, ask.from, ask.to, async (known) => {
      for (const p of known) if ((seen.get(p.repo)?.commits ?? -1) < p.commits) seen.set(p.repo, p);
      await within(wanted(seen.values()), 2, true);
    });
    if (scope === "self")
      for (const p of await privatePlaces(gh, r.run, login, ask.from).catch(() => []))
        if (!found.places.has(p.repo)) found.places.set(p.repo, p);
    const places = wanted(found.places.values()).sort((a, b) => b.commits - a.commits);
    await within(places, 0, false);
    open = true;
    places.forEach((p, i) => rank.set(p.repo, i));
    capped.repositoryDays = found.capped;
    const first = await head;
    await Promise.all([
      prsIn(r, q, ask.from, ask.to, (items) => prs.push(...items), first).then((days) => {
        capped.prDays = days;
      }),
      found.id
        ? commitsIn(r, found.id, places, ask.from, ask.to, (items) => {
            for (const c of items) commits.set(`${c.repo}@${c.sha}`, c);
          })
        : undefined,
    ]);
    if (!r.gaps.answered && r.gaps.error) throw r.gaps.error;
    const done = work();
    await noteSeenClosed(
      deps.db,
      [...new Set(done.items.filter((i) => i.private).map((i) => i.repo))].map((repo) => ({
        name: repo,
      })),
    );
    return done;
  };
  return { done: run(), soFar: () => ({ ...work(), reading: true }) };
}
