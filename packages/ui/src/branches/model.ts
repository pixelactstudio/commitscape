import {
  branchStateOf,
  heldBy,
  keptBack,
  movedAt,
  type BranchState,
  type GitBranch,
  type GitBranchPull,
  type GitBranches,
  type GitCommitSets,
  type GitHolder,
  type KeptBack,
  type PersonRow,
  type Presence,
} from "@commitscape/data";
import { grouped } from "../format";

const DAY = 86_400;

export const RANKED_OVER = 40;
export const RANKED_FIRST = 9;
export const RANKED_STEP = 50;

export type OpenState = Exclude<BranchState, "merged">;

export const STATE_WORDS: Record<OpenState, string> = {
  flight: "In flight",
  waiting: "Waiting",
  abandoned: "Abandoned",
};

export type BranchRow = {
  position: number;
  name: string;
  author: string;
  login: string | null;
  you: boolean;
  at: number;
  days: number;
  started: number | null;
  ahead: number;
  behind: number;
  state: OpenState;
  pull: number | null;
  moved: number;
  kept: KeptBack | null;
};

export type MergedRow = {
  name: string;
  author: string;
  login: string | null;
  how: "Merged" | "Squashed" | "Rebased";
  pull: number | null;
  at: number;
  kept: KeptBack | null;
};

export type Branches = {
  trunk: string;
  anchor: number;
  now: number;
  open: BranchRow[];
  merged: MergedRow[];
  bots: number;
  pullsRead: boolean;
  everPulled: boolean;
  commitSets?: GitCommitSets | undefined;
};

/** The open and merged branches as the page lists them, their ages counted back from `now`. */
export function branchesOf(data: GitBranches, viewer: string | null, now: number): Branches {
  const me = viewer?.toLowerCase() ?? null;
  const open: BranchRow[] = [];
  const merged: MergedRow[] = [];
  let bots = 0;
  data.branches.forEach((b: GitBranch, position) => {
    if (b.name === data.default) return;
    const state = branchStateOf(b, now);
    const pull = b.pull ?? null;
    const kept = keptBack(b, data);
    if (state === "merged") {
      merged.push({
        name: b.name,
        author: b.author,
        login: b.login,
        how: b.rebased ? "Rebased" : b.squashed ? "Squashed" : "Merged",
        pull: pull?.state === "MERGED" ? pull.number : null,
        at: pull?.mergedAt ?? b.at,
        kept,
      });
      return;
    }
    if (b.bot) {
      bots++;
      return;
    }
    open.push({
      position,
      name: b.name,
      author: b.author,
      login: b.login,
      you: me !== null && b.login?.toLowerCase() === me,
      at: b.at,
      days: Math.max(0, (now - b.at) / DAY),
      started: b.baseAt > 0 ? b.baseAt : null,
      ahead: b.ahead,
      behind: b.behind,
      state,
      pull: pull?.state === "OPEN" ? pull.number : null,
      moved: movedAt(b),
      kept,
    });
  });
  open.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  merged.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
  return {
    trunk: data.default,
    anchor: data.builtAt,
    now,
    open,
    merged,
    bots,
    pullsRead: data.pullsRead === true,
    everPulled: data.everPulled === true,
    commitSets: data.commitSets,
  };
}

/** How long before `now` something happened: "1 hour ago", "yesterday", "45 days ago", "4 years ago". */
export function since(at: number, now: number): string {
  const seconds = Math.max(0, now - at);
  if (seconds < DAY) {
    const hours = Math.round(seconds / 3600);
    if (hours < 1) return "under an hour ago";
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  const days = Math.floor(seconds / DAY);
  if (days === 1) return "yesterday";
  if (days < 1000) return `${grouped(days)} days ago`;
  return `${Math.round(days / 365.25)} years ago`;
}

const WORDS = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

export function inWords(n: number): string {
  return WORDS[n] ?? grouped(n);
}

export function capital(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** The commits the default branch lacks that these branches hold between them, a shared one counted once; null when the Build did not count them. */
export function commitsHeld(
  rows: readonly BranchRow[],
  sets: GitCommitSets | undefined,
): number | null {
  if (rows.length < 2) return rows[0]?.ahead ?? 0;
  return sets
    ? heldBy(
        sets,
        rows.map((b) => b.name),
      )
    : null;
}

export function headline({ open, merged, bots, trunk, now }: Branches): string {
  const still = open.filter((b) => b.state === "abandoned").length;
  const [only] = open;
  if (!only) return merged.length + bots > 0 ? "No branch is open" : `No branch besides ${trunk}`;
  if (open.length === 1)
    return still > 0
      ? "One branch, and it has not moved in 90 days"
      : `One branch, and it moved ${since(only.moved, now)}`;
  if (still === 0) return `${grouped(open.length)} branches, and none has been left for 90 days`;
  return `${grouped(still)} of ${grouped(open.length)} branches ${still === 1 ? "has" : "have"} not moved in 90 days`;
}

export function note(data: Branches): string {
  const { open, trunk, commitSets } = data;
  const stale = open.filter((b) => b.state === "abandoned");
  if (open.length === 0) {
    const straight = data.pullsRead && !data.everPulled && data.merged.length + data.bots === 0;
    const now = straight ? `Commits go straight to ${trunk}.` : "Nothing is open now.";
    return `${now} A branch shows here as soon as it has a commit ${trunk} does not have.`;
  }
  if (open.length > RANKED_OVER && stale.length > 0) {
    const theirs = commitsHeld(stale, commitSets);
    const all = commitsHeld(open, commitSets);
    if (theirs !== null && all !== null)
      return `They hold ${grouped(theirs)} of the ${grouped(all)} commits that ${trunk} does not have. A line is a branch, or what one person has open.`;
  }
  return `A line is a branch, or what one person has open: from its newest last commit to its oldest, as thick as the commits ${trunk} does not have.`;
}

const PLAIN = /^[A-Za-z0-9._/@+][A-Za-z0-9._/@+-]*$/;

const quoted = (name: string) => (PLAIN.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`);

/** The command that deletes branches on the remote. Names come from other people, so each is quoted for the shell. */
export function deleteCommand(names: readonly string[]): string {
  const dashed = names.some((n) => n.startsWith("-")) ? " --" : "";
  return `git push origin --delete${dashed} ${names.map(quoted).join(" ")}`;
}

const KEPT: Record<Exclude<KeptBack, "default" | "unread">, readonly [string, string]> = {
  "open-pull": ["has a pull request open", "have a pull request open"],
  base: ["had pull requests merged into it", "had pull requests merged into them"],
  "long-lived": ["has a long-lived name", "have long-lived names"],
  bot: ["is a Bot’s working branch", "are Bots’ working branches"],
};

/** How many merged branches are kept from deletion and why, in one sentence; null when none is. */
export function keptWords(merged: readonly MergedRow[]): string | null {
  const held = merged.filter((b) => b.kept !== null);
  if (held.length === 0) return null;
  if (held.some((b) => b.kept === "unread"))
    return "Not every pull request is read yet, so no merged branch is offered for deletion.";
  const why = (Object.keys(KEPT) as (keyof typeof KEPT)[]).flatMap((reason) => {
    const n = held.filter((b) => b.kept === reason).length;
    return n > 0 ? [`${grouped(n)} ${KEPT[reason][n === 1 ? 0 : 1]}`] : [];
  });
  return `${grouped(held.length)} merged ${held.length === 1 ? "branch is" : "branches are"} kept back: ${why.join(", ")}.`;
}

export type SilentBranch = BranchRow & { presence: Exclude<Presence, "active"> };

const presenceAt = (seen: number, anchor: number): Presence => {
  const days = (anchor - seen) / DAY;
  return days <= 180 ? "active" : days <= 365 ? "quiet" : "gone";
};

/** The open branches whose author is Quiet or Gone, most commits first: last seen on the default branch or on the branch itself. */
export function silentBranches(
  { open, anchor }: Branches,
  people: readonly PersonRow[],
): SilentBranch[] {
  const seen = new Map<string, number>();
  for (const p of people) {
    const last = p.last_commit ?? p.last;
    for (const key of [p.person.login?.toLowerCase(), p.person.name]) {
      if (key) seen.set(key, Math.max(last, seen.get(key) ?? 0));
    }
  }
  return open
    .flatMap((b) => {
      const known = seen.get(b.login?.toLowerCase() ?? b.author) ?? seen.get(b.author) ?? 0;
      const presence = presenceAt(Math.max(known, b.at), anchor);
      return presence === "active" ? [] : [{ ...b, presence }];
    })
    .sort((a, b) => b.ahead - a.ahead || a.name.localeCompare(b.name));
}

export function changedLast(
  holders: readonly GitHolder[],
  author: { author: string; login: string | null },
): string | null {
  const others = holders.filter(
    (h) =>
      h.name !== author.author &&
      (author.login === null || h.login?.toLowerCase() !== author.login.toLowerCase()),
  );
  const last = others.reduce<GitHolder | null>((a, h) => (!a || h.last > a.last ? h : a), null);
  return last ? (last.name.split(" ")[0] ?? last.name) : null;
}

export function forkNote(pulls: number, repo: string, listed: boolean): string {
  const more = listed ? " more" : "";
  return pulls === 1
    ? `1${more} open pull request comes from a fork, so its branch is not in ${repo}.`
    : `${grouped(pulls)}${more} open pull requests come from forks, so their branches are not in ${repo}.`;
}

export const PIECES_MAX = 20;

export type PieceFilter = { author: string; state: OpenState };

export type Piece = {
  key: string;
  kind: "branch" | "group" | "rest";
  title: string;
  note: string | null;
  author: string;
  login: string | null;
  you: boolean;
  state: OpenState;
  count: number;
  ahead: number | null;
  weight: number;
  newest: number;
  oldest: number;
  names: string[];
  prefix: string | null;
  filter: PieceFilter | null;
  open: string | null;
};

/** What a branch's author is called in the address and the filters: the GitHub login, else the name, in lower case. */
export const authorKey = (b: { login: string | null; author: string }): string =>
  (b.login ?? b.author).toLowerCase();

const DELIMITERS = "/-_.";

/** What the names of a few branches start with, cut after a `/`, `-`, `_` or `.`: the whole start they share, else the first part most of them share. Null when they share none worth saying. */
export function prefixOf(names: readonly string[]): string | null {
  if (names.length < 2) return null;
  let start = names[0] ?? "";
  for (const n of names) while (!n.startsWith(start)) start = start.slice(0, -1);
  const cut = Math.max(...[...DELIMITERS].map((d) => start.lastIndexOf(d)));
  if (cut >= 2) return start.slice(0, cut + 1);
  const firsts = new Map<string, number>();
  for (const n of names) {
    const at = [...n].findIndex((c, i) => i > 0 && DELIMITERS.includes(c));
    if (at > 0) firsts.set(n.slice(0, at + 1), (firsts.get(n.slice(0, at + 1)) ?? 0) + 1);
  }
  const [best] = [...firsts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return best && best[1] >= Math.ceil(names.length * 0.6) ? best[0] : null;
}

const single = (b: BranchRow): Piece => ({
  key: `b:${b.name}`,
  kind: "branch",
  title: b.name,
  note: b.you ? "You" : b.author,
  author: b.author,
  login: b.login,
  you: b.you,
  state: b.state,
  count: 1,
  ahead: b.ahead,
  weight: b.ahead,
  newest: b.days,
  oldest: b.days,
  names: [b.name],
  prefix: null,
  filter: null,
  open: b.name,
});

const together = (list: readonly BranchRow[], sets: GitCommitSets | undefined): Piece => {
  const [one] = list as [BranchRow, ...BranchRow[]];
  const names = list.map((b) => b.name);
  const prefix = prefixOf(names);
  const held = commitsHeld(list, sets);
  return {
    key: `g:${one.state}:${authorKey(one)}`,
    kind: "group",
    title: one.you ? "You" : one.author,
    note: `${grouped(list.length)} branches`,
    author: one.author,
    login: one.login,
    you: one.you,
    state: one.state,
    count: list.length,
    ahead: held,
    weight: held ?? Math.max(...list.map((b) => b.ahead)),
    newest: Math.min(...list.map((b) => b.days)),
    oldest: Math.max(...list.map((b) => b.days)),
    names,
    prefix,
    filter: { author: authorKey(one), state: one.state },
    open: null,
  };
};

const restOf = (
  pieces: readonly Piece[],
  rows: readonly BranchRow[],
  sets: GitCommitSets | undefined,
): Piece => {
  const [one] = pieces as [Piece, ...Piece[]];
  const people = new Set(pieces.map((p) => `${p.login ?? p.author}`.toLowerCase()));
  const count = pieces.reduce((n, p) => n + p.count, 0);
  const names = new Set(pieces.flatMap((p) => p.names));
  const held = commitsHeld(
    rows.filter((b) => names.has(b.name)),
    sets,
  );
  return {
    key: "rest",
    kind: "rest",
    title: "The others",
    note: `${grouped(count)} ${count === 1 ? "branch" : "branches"} by ${grouped(people.size)} ${people.size === 1 ? "person" : "people"}`,
    author: "",
    login: null,
    you: false,
    state: one.state,
    count,
    ahead: held,
    weight: held ?? Math.max(...pieces.map((p) => p.weight)),
    newest: Math.min(...pieces.map((p) => p.newest)),
    oldest: Math.max(...pieces.map((p) => p.oldest)),
    names: [...names],
    prefix: null,
    filter: null,
    open: null,
  };
};

const byNewest = (a: Piece, b: Piece) =>
  a.newest - b.newest || b.weight - a.weight || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** The open branches as at most `max` pieces to draw: each branch when there are few, else what each person has open in each state, and the smallest of those put together as the others. Newest first, the others last. */
export function piecesOf(
  rows: readonly BranchRow[],
  max = PIECES_MAX,
  sets?: GitCommitSets,
): Piece[] {
  if (rows.length === 0) return [];
  if (rows.length <= max) return rows.map(single).sort(byNewest);
  const groups = new Map<string, BranchRow[]>();
  for (const b of rows) {
    const key = `${b.state}|${authorKey(b)}`;
    const held = groups.get(key);
    if (held) held.push(b);
    else groups.set(key, [b]);
  }
  const pieces = [...groups.values()].map((list) =>
    list.length === 1 ? single(list[0]!) : together(list, sets),
  );
  if (pieces.length <= max) return pieces.sort(byNewest);
  const largest = [...pieces].sort((a, b) => b.weight - a.weight || byNewest(a, b));
  const kept = largest.slice(0, max - 1).sort(byNewest);
  return [...kept, restOf(largest.slice(max - 1), rows, sets)];
}

const HOUR = 1 / 24;

const TICKS: readonly (readonly [number, string])[] = [
  [HOUR, "1 hour"],
  [3 * HOUR, "3 hours"],
  [6 * HOUR, "6 hours"],
  [12 * HOUR, "12 hours"],
  [1, "1 day"],
  [2, "2 days"],
  [3, "3 days"],
  [7, "1 week"],
  [14, "2 weeks"],
  [30, "30 days"],
  [60, "60 days"],
  [90, "90 days"],
  [180, "6 months"],
  [365, "1 year"],
  [730, "2 years"],
  [1095, "3 years"],
  [1826, "5 years"],
  [3652, "10 years"],
  [5479, "15 years"],
];

export type Axis = {
  at: (days: number) => number;
  ticks: { at: number; label: string }[];
  span: number;
};

const TICK_GAP = 0.09;
const TICK_LAST = 0.95;

/** The time axis of the pieces: from now to the oldest last commit, stretched near now so hours show when everything is young and years when it is not. `at` gives a place from 0 to 1 for an age in days. */
export function axisOf(pieces: readonly Pick<Piece, "oldest">[]): Axis {
  const oldest = pieces.reduce((n, p) => Math.max(n, p.oldest), 0);
  const span = Math.max(2 * HOUR, oldest * 1.06);
  const knee = Math.min(7, Math.max(HOUR, span / 24));
  const whole = Math.log(1 + span / knee);
  const at = (days: number) => Math.min(1, Math.max(0, Math.log(1 + days / knee) / whole));
  const ticks = [{ at: 0, label: "Now" }];
  for (const [days, label] of TICKS) {
    const place = at(days);
    if (days > span || place > TICK_LAST) break;
    if (place - (ticks.at(-1)?.at ?? 0) >= TICK_GAP) ticks.push({ at: place, label });
  }
  return { at, ticks, span };
}

/** How thick a piece is, in pixels, by the commits main does not have. */
export const thicknessOf = (ahead: number): number =>
  Math.round(Math.min(18, 8 + 3.2 * Math.log(1 + Math.max(0, ahead))));

/** Whether a branch is one of those a piece stands for. */
export function inPiece(
  b: Pick<BranchRow, "login" | "author" | "state">,
  piece: PieceFilter,
): boolean {
  return authorKey(b) === piece.author && b.state === piece.state;
}

export type BranchFacts = {
  position: number;
  name: string;
  author: string;
  login: string | null;
  you: boolean;
  state: BranchState;
  how: MergedRow["how"] | null;
  at: number;
  started: number | null;
  ahead: number;
  behind: number;
  subject: string;
  parent: string | null;
  pull: GitBranchPull | null;
  now: number;
  trunk: string;
  kept: KeptBack | null;
};

/** What the list knows of one branch by its name: null when there is no such branch, or it is the default one. */
export function factsOf(
  data: GitBranches,
  name: string,
  viewer: string | null,
  now: number,
): BranchFacts | null {
  const position = data.branches.findIndex((b) => b.name === name);
  const b = data.branches[position];
  if (!b || name === data.default) return null;
  const state = branchStateOf(b, now);
  return {
    position,
    name: b.name,
    author: b.author,
    login: b.login,
    you: viewer !== null && b.login?.toLowerCase() === viewer.toLowerCase(),
    state,
    how: state === "merged" ? (b.rebased ? "Rebased" : b.squashed ? "Squashed" : "Merged") : null,
    at: b.at,
    started: b.baseAt > 0 ? b.baseAt : null,
    ahead: b.ahead,
    behind: b.behind,
    subject: b.subject,
    parent: b.parent,
    pull: b.pull ?? null,
    now,
    trunk: data.default,
    kept: keptBack(b, data),
  };
}

const STAYS: Record<KeptBack, string> = {
  default: "It is the default branch, so it stays.",
  "open-pull": "A pull request that is open starts from it or goes into it, so it stays.",
  base: "Pull requests were merged into it, so it stays.",
  "long-lived": "Its name is one a project keeps for good, so it stays.",
  bot: "A Bot works on it, so it stays.",
  unread: "Not every pull request is read yet, so it is not offered for deletion.",
};

/** The one sentence under a branch's name: what state it is in and what became of its work. */
export function branchLine(f: BranchFacts): string {
  const trunk = capital(f.trunk);
  if (f.state === "merged") {
    const into = `${f.how ?? "Merged"} into ${f.trunk}${f.pull?.state === "MERGED" ? ` as #${f.pull.number}` : ""}`;
    const holds = `${into}. ${trunk} holds everything in it`;
    return f.kept === null ? `${holds}, so it can go.` : `${holds}. ${STAYS[f.kept]}`;
  }
  const last = `Its last commit was ${since(f.at, f.now)}`;
  if (f.pull?.state === "OPEN") {
    if (f.state === "abandoned")
      return `Abandoned: ${last}, though pull request #${f.pull.number} is still open.`;
    return `${STATE_WORDS[f.state]}: ${f.pull.draft ? "a draft pull request is" : "a pull request is"} open. ${last}.`;
  }
  if (f.state === "abandoned") return `Abandoned: ${last}, and no pull request is open.`;
  if (f.state === "waiting") return `Waiting: ${last}, and no pull request is open.`;
  return `${STATE_WORDS[f.state]}: ${last}.`;
}
