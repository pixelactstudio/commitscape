import {
  branchStateOf,
  type BranchState,
  type GitBranch,
  type GitBranches,
  type GitHolder,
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
};

export type MergedRow = {
  name: string;
  author: string;
  login: string | null;
  how: "Merged" | "Squashed" | "Rebased";
  pull: number | null;
  at: number;
};

export type Branches = {
  trunk: string;
  anchor: number;
  open: BranchRow[];
  merged: MergedRow[];
  bots: number;
};

export function branchesOf(data: GitBranches, viewer: string | null): Branches {
  const me = viewer?.toLowerCase() ?? null;
  const open: BranchRow[] = [];
  const merged: MergedRow[] = [];
  let bots = 0;
  data.branches.forEach((b: GitBranch, position) => {
    if (b.name === data.default) return;
    const state = branchStateOf(b, data.builtAt);
    const pull = b.pull ?? null;
    if (state === "merged") {
      merged.push({
        name: b.name,
        author: b.author,
        login: b.login,
        how: b.rebased ? "Rebased" : b.squashed ? "Squashed" : "Merged",
        pull: pull?.state === "MERGED" ? pull.number : null,
        at: pull?.mergedAt ?? b.at,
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
      days: Math.max(0, (data.builtAt - b.at) / DAY),
      started: b.baseAt > 0 ? b.baseAt : null,
      ahead: b.ahead,
      behind: b.behind,
      state,
      pull: pull?.state === "OPEN" ? pull.number : null,
    });
  });
  open.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  merged.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
  return { trunk: data.default, anchor: data.builtAt, open, merged, bots };
}

/** How long before the last read something happened: "1 hour ago", "yesterday", "45 days ago", "4 years ago". */
export function since(at: number, anchor: number): string {
  const seconds = Math.max(0, anchor - at);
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

export function headline({ open, trunk, anchor }: Branches): string {
  const still = open.filter((b) => b.state === "abandoned").length;
  const [only] = open;
  if (!only) return `No branch besides ${trunk}`;
  if (open.length === 1)
    return still > 0
      ? "One branch, and it has not moved in 90 days"
      : `One branch, and it moved ${since(only.at, anchor)}`;
  if (still === 0) return `${grouped(open.length)} branches, and none has been left for 90 days`;
  return `${grouped(still)} of ${grouped(open.length)} branches ${still === 1 ? "has" : "have"} not moved in 90 days`;
}

export function note({ open, trunk }: Branches): string {
  const stale = open.filter((b) => b.state === "abandoned");
  if (open.length === 0)
    return `Commits go straight to ${trunk}. A branch shows here as a piece of land as soon as it has a commit ${trunk} does not have.`;
  if (open.length > RANKED_OVER && stale.length > 0) {
    const sum = (rows: readonly BranchRow[]) => rows.reduce((n, b) => n + b.ahead, 0);
    return `They hold ${grouped(sum(stale))} of the ${grouped(sum(open))} commits that ${trunk} does not have. A piece of land is a branch, as large as its commits.`;
  }
  return `A piece of land is a branch. It is as large as the commits ${trunk} does not have, and drifts further out the longer nobody commits.`;
}

const PLAIN = /^[A-Za-z0-9._/@+][A-Za-z0-9._/@+-]*$/;

const quoted = (name: string) => (PLAIN.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`);

/** The command that deletes branches on the remote. Names come from other people, so each is quoted for the shell. */
export function deleteCommand(names: readonly string[]): string {
  const dashed = names.some((n) => n.startsWith("-")) ? " --" : "";
  return `git push origin --delete${dashed} ${names.map(quoted).join(" ")}`;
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
