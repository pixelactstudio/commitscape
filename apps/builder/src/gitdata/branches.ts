import {
  GIT_FORMAT,
  type GitBranch,
  type GitBranchDetail,
  type GitBranches,
  type GitCommitSets,
  type GitTag,
} from "@commitscape/data";
import { git, Late, pooled, text, type Git } from "./exec";
import { blobOf, eachLine, fetchBlobs, missingBlobs } from "../lean";
import { parseNumstat } from "./pulls";

export type BranchLimits = { branches: number; tags: number; commits: number };

type Ref = {
  name: string;
  sha: string;
  at: number;
  author: string;
  login: string | null;
  subject: string;
};

const SEP = "\x1f";

const NOREPLY = /^(?:\d+\+)?([A-Za-z0-9-]+(?:\[bot\])?)@users\.noreply\.github\.com$/i;

/** The account a GitHub noreply address names, else null. */
export const loginOfEmail = (email: string): string | null =>
  NOREPLY.exec(email.trim())?.[1]?.toLowerCase() ?? null;
const AT_ONCE = 8;
const FORMAT = [
  "%(refname)",
  "%(objectname)",
  "%(committerdate:unix)",
  "%(authorname)",
  "%(authoremail)",
  "%(subject)",
].join(SEP);

/** The remote's default branch: what `origin/HEAD` points at, else the checked-out branch's name. */
export async function defaultBranch(g: Git): Promise<string> {
  const ref = await text(g, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).catch(
    () => "",
  );
  if (ref.trim().startsWith("origin/")) return ref.trim().slice("origin/".length);
  return (
    (await text(g, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "HEAD")).trim() || "HEAD"
  );
}

async function remoteRefs(g: Git): Promise<Ref[]> {
  const out = await text(
    g,
    ["for-each-ref", "--sort=-committerdate", `--format=${FORMAT}`, "refs/remotes/origin"],
    { maxBytes: 128 * 1024 * 1024 },
  );
  const refs: Ref[] = [];
  const names = new Map<string, string>();
  for (const line of out.split("\n")) {
    const [ref = "", sha = "", at = "0", author = "", email = "", ...subject] = line.split(SEP);
    const name = ref.slice("refs/remotes/origin/".length);
    if (!sha || !name || name === "HEAD") continue;
    const address = email.replace(/^<|>$/g, "");
    const named = names.get(address.toLowerCase()) ?? author;
    if (address) names.set(address.toLowerCase(), named);
    refs.push({
      name,
      sha,
      at: Number(at) || 0,
      author: named,
      login: loginOfEmail(address),
      subject: subject.join(SEP),
    });
  }
  return refs;
}

const VERSION = /(?:^|[-_/@.])v?\d+\.\d+/i;
const VERSIONS_MAX = 5000;

/** Whether a tag's name holds a version, as `v1.2`, `15.0.0` or `grep-0.2.3` do. */
export const isVersionTag = (name: string): boolean => VERSION.test(name);

/** The tags, newest first: every one named like a version (up to a few thousand) and the newest `limit` of the others. */
export function keptTags(all: GitTag[], limit: number): GitTag[] {
  let versions = 0;
  let others = 0;
  return all.filter((t) => (isVersionTag(t.name) ? versions++ < VERSIONS_MAX : others++ < limit));
}

async function tagsOf(g: Git, limit: number): Promise<{ tags: GitTag[]; total: number }> {
  const out = await text(
    g,
    [
      "for-each-ref",
      "--sort=-creatordate",
      "--format=%(refname:lstrip=2)%1f%(objectname)%1f%(*objectname)%1f%(creatordate:unix)",
      "refs/tags",
    ],
    { maxBytes: 64 * 1024 * 1024 },
  ).catch(() => "");
  const all: GitTag[] = [];
  for (const line of out.split("\n")) {
    const [name = "", sha = "", peeled = "", at = "0"] = line.split(SEP);
    if (name) all.push({ name, sha: peeled || sha, at: Number(at) || 0 });
  }
  return { tags: keptTags(all, limit), total: all.length };
}

async function datesOf(g: Git, shas: string[]): Promise<Map<string, number>> {
  const dates = new Map<string, number>();
  if (shas.length === 0) return dates;
  const out = await text(g, ["log", "--no-walk=unsorted", "--stdin", "--format=%H %ct"], {
    input: `${shas.join("\n")}\n`,
  }).catch(() => "");
  for (const line of out.split("\n")) {
    const [sha = "", at = ""] = line.split(" ");
    if (sha && at) dates.set(sha, Number(at));
  }
  return dates;
}

type Dag = { reach: Uint32Array[] };

/** The commits the default branch lacks, gathered by which of the named branches hold them, so any group of branches can be counted with a shared commit counted once. */
export function commitSetsOf(dag: Dag, names: string[]): GitCommitSets {
  const found = new Map<string, { commits: number; in: number[] }>();
  const commits = (dag.reach[0]?.length ?? 0) * 32;
  for (let c = 0; c < commits; c++) {
    const holding: number[] = [];
    for (let b = 0; b < dag.reach.length; b++)
      if (((dag.reach[b]![c >> 5]! >>> (c & 31)) & 1) === 1) holding.push(b);
    if (holding.length === 0) continue;
    const key = holding.join();
    const had = found.get(key);
    if (had) had.commits++;
    else found.set(key, { commits: 1, in: holding });
  }
  return { names, sets: [...found.values()] };
}

async function dagOf(g: Git, tips: string[], default_: string, max: number): Promise<Dag | null> {
  const out = await git(g, ["rev-list", "--parents", "--topo-order", "--stdin"], {
    input: `${[...new Set(tips)].join("\n")}\n^${default_}\n`,
    maxBytes: max * 130,
  });
  if (out.code !== 0 || out.timedOut || out.capped) return null;
  const lines = out.out
    .toString("latin1")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" "));
  if (lines.length > max) return null;
  const at = new Map<string, number>();
  lines.forEach(([sha = ""], i) => at.set(sha, i));
  const bits = new Map<string, number>();
  for (const tip of tips) if (!bits.has(tip)) bits.set(tip, bits.size);
  const words = Math.ceil(bits.size / 32);
  const mask = new Uint32Array(lines.length * words);
  for (const [tip, bit] of bits) {
    const i = at.get(tip);
    if (i !== undefined) mask[i * words + (bit >> 5)]! |= 1 << (bit & 31);
  }
  for (let i = 0; i < lines.length; i++) {
    for (const parent of (lines[i] as string[]).slice(1)) {
      const j = at.get(parent);
      if (j !== undefined)
        for (let w = 0; w < words; w++) mask[j * words + w]! |= mask[i * words + w]!;
    }
  }
  const size = Math.ceil(lines.length / 32);
  const columns = Array.from({ length: bits.size }, () => new Uint32Array(size));
  for (let i = 0; i < lines.length; i++) {
    for (let w = 0; w < words; w++) {
      let m = mask[i * words + w] as number;
      while (m !== 0) {
        const low = m & -m;
        (columns[(w << 5) + (31 - Math.clz32(low))] as Uint32Array)[i >> 5]! |= 1 << (i & 31);
        m ^= low;
      }
    }
  }
  return { reach: tips.map((t) => columns[bits.get(t) as number] as Uint32Array) };
}

const popcount = (x: number) => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

const sharedBy = (a: Uint32Array, b: Uint32Array) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) n += popcount((a[i] as number) & (b[i] as number));
  return n;
};

/** Infers, from the commit graph alone, which branch each unmerged branch came out of; the default branch for the rest. */
export function parentsOf(dag: Dag, tips: Ref[]): { parent: (string | null)[]; shared: number[] } {
  const size = dag.reach.map((r) => r.reduce((n, w) => n + popcount(w), 0));
  const parent: (string | null)[] = tips.map(() => null);
  const shared: number[] = tips.map(() => 0);
  const older = (c: Ref, b: Ref) => c.at < b.at || (c.at === b.at && c.name < b.name);
  for (let b = 0; b < tips.length; b++) {
    const self = tips[b] as Ref;
    let best = -1;
    let bestDistance = Infinity;
    let bestShared = 0;
    for (let c = 0; c < tips.length; c++) {
      if (c === b) continue;
      const other = tips[c] as Ref;
      const both = sharedBy(dag.reach[b] as Uint32Array, dag.reach[c] as Uint32Array);
      const distance = (size[b] as number) - both;
      if (both === 0 || distance === 0) continue;
      if (both !== size[c] && !older(other, self)) continue;
      const better =
        best === -1 ||
        distance < bestDistance ||
        (distance === bestDistance &&
          (both > bestShared ||
            (both === bestShared &&
              !older(other, tips[best] as Ref) &&
              other.name !== (tips[best] as Ref).name)));
      if (better) {
        best = c;
        bestDistance = distance;
        bestShared = both;
      }
    }
    if (best !== -1) {
      parent[b] = (tips[best] as Ref).name;
      shared[b] = bestShared;
    }
  }
  return { parent, shared };
}

type Tip = { sha: string; bases: string[] };
type Version = { mode: string; oid: string };

async function eachChange(
  g: Git,
  tips: Tip[],
  onChange: (tip: string, path: string, was: Version, is: Version) => void,
): Promise<void> {
  const pairs = tips.flatMap((t) => t.bases.map((base) => `${t.sha} ${base}\n`));
  if (pairs.length === 0) return;
  let tip = "";
  await eachLine(
    g,
    ["diff-tree", "--stdin", "-r", "--no-renames", "--raw", "--no-abbrev"],
    (line) => {
      if (!line.startsWith(":")) {
        tip = line;
        return;
      }
      const [facts = "", path = ""] = line.slice(1).split("\t");
      const [wasMode = "", isMode = "", was = "", is = ""] = facts.split(" ");
      onChange(tip, path, { mode: wasMode, oid: was }, { mode: isMode, oid: is });
    },
    { input: pairs.join("") },
  );
}

/** Fetches at once what a blobless clone lacks of the files these branches change since their bases. Git would fetch it too when it merges or compares them, but with a request for each branch or more. */
async function fetchChanged(g: Git, tips: Tip[]): Promise<void> {
  const wanted = new Set<string>();
  await eachChange(g, tips, (_tip, _path, was, is) => {
    for (const { mode, oid } of [was, is]) {
      const blob = blobOf(mode, oid);
      if (blob) wanted.add(blob);
    }
  });
  await fetchBlobs(g, await missingBlobs(g, [...wanted]));
}

/** The branches that change a file the default branch still holds as their only merge base did. Merging one of these would change that file, so none is on the default branch already, and only the others need a trial merge to tell. */
export async function apartFrom(g: Git, head: string, tips: Tip[]): Promise<Set<string>> {
  const apart = new Set<string>();
  const alone = tips.filter((t) => t.bases.length === 1);
  if (alone.length === 0) return apart;
  const held = new Map<string, string>();
  await eachLine(g, ["ls-tree", "-r", "--full-tree", head], (line) => {
    const [facts = "", path = ""] = line.split("\t");
    const [mode = "", , oid = ""] = facts.split(" ");
    held.set(path, `${mode} ${oid}`);
  });
  await eachChange(g, alone, (tip, path, was) => {
    if (held.get(path) === `${was.mode} ${was.oid}`) apart.add(tip);
  });
  return apart;
}

async function takenBy(g: Git, head: string, tips: Tip[]): Promise<Set<string>> {
  const taken = new Set<string>();
  const apart = await apartFrom(g, head, tips).catch(() => new Set<string>());
  const unsure = tips.filter((t) => !apart.has(t.sha));
  if (unsure.length === 0) return taken;
  const tree = (await text(g, ["rev-parse", `${head}^{tree}`]).catch(() => "")).trim();
  if (!tree) return taken;
  await fetchChanged(g, unsure).catch(() => undefined);
  await pooled(g, unsure, AT_ONCE, async (r) => {
    const merged = await git(g, ["merge-tree", "--write-tree", "--no-messages", head, r.sha]).catch(
      () => null,
    );
    if (
      merged &&
      merged.code === 0 &&
      merged.out.toString("latin1").split("\n")[0]?.trim() === tree
    )
      taken.add(r.sha);
  });
  return taken;
}

const IDENTITY = "%at%x1f%ae%x1f%s";
const TRUNK_MS = 30_000;
const OWN_COMMITS = 50_000;
const DAY = 86_400;

/** The branches whose every commit stands on the default branch again, one by one: a rebase writes a commit anew but keeps its author, the moment it was written and its subject. Merge commits a rebase drops are passed over; empty when it cannot be told in time. */
export async function rebasedOnto(
  g: Git,
  head: string,
  tips: string[],
  max: number,
): Promise<Set<string>> {
  const none = new Set<string>();
  if (tips.length === 0) return none;
  const own = await git(
    g,
    ["log", "--topo-order", "--reverse", `--format=%H%x1f%P%x1f${IDENTITY}`, "--stdin"],
    {
      input: `${[...new Set(tips)].join("\n")}\n^${head}\n`,
      maxBytes: Math.min(max, OWN_COMMITS) * 400,
    },
  );
  if (own.code !== 0 || own.timedOut || own.capped) return none;
  const commits = own.out
    .toString("latin1")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", parents = "", ...identity] = line.split(SEP);
      return {
        sha,
        parents: parents.split(" ").filter(Boolean),
        written: Number(identity[0]) || 0,
        identity: identity.join(SEP),
      };
    });
  const wanted = new Set(commits.filter((c) => c.parents.length < 2).map((c) => c.identity));
  if (wanted.size === 0) return none;
  const since = commits.reduce((t, c) => Math.min(t, c.written), Infinity) - DAY;
  const landed = new Set<string>();
  let rest = "";
  const trunk = await git(
    g,
    ["log", "--no-merges", `--since=@${Math.max(0, since)} +0000`, `--format=${IDENTITY}`, head],
    {
      timeoutMs: TRUNK_MS,
      onData: (chunk) => {
        const lines = (rest + chunk.toString("latin1")).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) if (wanted.has(line)) landed.add(line);
      },
    },
  );
  if (trunk.code !== 0 || trunk.timedOut) return none;
  const seen = new Map<string, { whole: boolean; any: boolean }>();
  for (const c of commits) {
    const before = c.parents.flatMap((p) => seen.get(p) ?? []);
    const merge = c.parents.length > 1;
    const again = !merge && landed.has(c.identity);
    seen.set(c.sha, {
      whole: (merge || again) && before.every((b) => b.whole),
      any: again || before.some((b) => b.any),
    });
  }
  return new Set(tips.filter((t) => seen.get(t)?.whole && seen.get(t)?.any));
}

async function distancesOf(
  g: Git,
  head: string,
  refs: Ref[],
): Promise<Map<string, { ahead: number; behind: number }>> {
  if (refs.length === 0) return new Map();
  const out = await text(
    g,
    ["for-each-ref", "--stdin", `--format=%(objectname)${SEP}%(ahead-behind:${head})`],
    { input: refs.map((r) => `refs/remotes/origin/${r.name}\n`).join("") },
  );
  return new Map(
    out
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha = "", counts = ""] = line.split(SEP);
        const [ahead = 0, behind = 0] = counts.split(" ").map(Number);
        return [sha, { ahead, behind }];
      }),
  );
}

/** Reads every branch on the remote, newest tip first and capped, with how far each is ahead of and behind the default branch, and the tags with their dates. */
export async function readBranches(
  g: Git,
  limits: BranchLimits,
  builtAt: number,
): Promise<GitBranches> {
  const name = await defaultBranch(g);
  const refs = await remoteRefs(g);
  const root = refs.find((r) => r.name === name);
  const head = root?.sha ?? (await text(g, ["rev-parse", "HEAD"])).trim();
  const others = refs.filter((r) => r.name !== name).slice(0, Math.max(0, limits.branches - 1));
  const distances = await distancesOf(g, head, others);
  const rows = await pooled(g, others, AT_ONCE, async (r) => {
    const bases = await text(g, ["merge-base", "--all", head, r.sha]).catch(() => "");
    const distance = distances.get(r.sha) ?? { ahead: 0, behind: 0 };
    return { ...distance, bases: bases.split("\n").filter(Boolean) };
  });
  const dates = await datesOf(g, [...new Set(rows.flatMap((r) => r?.bases[0] ?? []))]);
  const taken = await takenBy(
    g,
    head,
    others.flatMap((r, i) => {
      const row = rows[i];
      return row && row.ahead > 0 ? [{ sha: r.sha, bases: row.bases }] : [];
    }),
  );
  const rebased = await rebasedOnto(
    g,
    head,
    others.filter((_, i) => (rows[i]?.ahead ?? 0) > 0).map((r) => r.sha),
    limits.commits,
  );
  const open = others
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => (rows[i]?.ahead ?? 0) > 0 && !taken.has(r.sha));
  const dag =
    open.length > 1
      ? await dagOf(
          g,
          open.map(({ r }) => r.sha),
          head,
          limits.commits,
        ).catch(() => null)
      : null;
  const inferred = dag
    ? parentsOf(
        dag,
        open.map(({ r }) => r),
      )
    : null;
  const parentOf = new Map<number, { parent: string | null; shared: number }>();
  open.forEach(({ i }, k) =>
    parentOf.set(i, { parent: inferred?.parent[k] ?? null, shared: inferred?.shared[k] ?? 0 }),
  );
  const branches: GitBranch[] = [];
  if (root)
    branches.push({
      name,
      sha: root.sha,
      at: root.at,
      author: root.author,
      login: root.login,
      subject: root.subject,
      ahead: 0,
      behind: 0,
      base: root.sha,
      baseAt: root.at,
      merged: false,
      squashed: false,
      rebased: false,
      parent: null,
      shared: 0,
    });
  others.forEach((r, i) => {
    const row = rows[i];
    if (!row) return;
    const base = row.bases[0] ?? "";
    const inference = parentOf.get(i);
    branches.push({
      name: r.name,
      sha: r.sha,
      at: r.at,
      author: r.author,
      login: r.login,
      subject: r.subject,
      ahead: row.ahead,
      behind: row.behind,
      base,
      baseAt: dates.get(base) ?? 0,
      merged: row.ahead === 0 || taken.has(r.sha),
      squashed: row.ahead > 0 && taken.has(r.sha) && !rebased.has(r.sha),
      rebased: rebased.has(r.sha),
      parent: inference?.parent ?? name,
      shared: inference?.shared ?? 0,
    });
  });
  const { tags, total } = await tagsOf(g, limits.tags);
  return {
    v: GIT_FORMAT,
    builtAt,
    default: name,
    head,
    total: refs.length + (root ? 0 : 1),
    inferred: dag !== null || open.length <= 1,
    branches,
    tags,
    tagsTotal: total,
    ...(dag
      ? {
          commitSets: commitSetsOf(
            dag,
            open.map(({ r }) => r.name),
          ),
        }
      : {}),
  };
}

const unlessLate = (e: unknown) => {
  if (e instanceof Late) throw e;
  return "";
};

const DETAIL_COMMITS = 100;
const DETAIL_FILES = 200;

const changed = (f: { added: number | null; removed: number | null }) =>
  f.added === null && f.removed === null ? -1 : (f.added ?? 0) + (f.removed ?? 0);

/** A branch's changed files, most lines changed first (binary files, which have no line counts, last), then by path. */
export const byLinesChanged = <
  T extends { path: string; added: number | null; removed: number | null },
>(
  files: T[],
): T[] =>
  [...files].sort(
    (a, b) => changed(b) - changed(a) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  );

/** Reads, for each branch with unmerged work, its commits and the files it changes against its inferred parent, most lines changed first. A branch git had no time to answer for is left out, so it does not pass for one without commits; one that shares no history with its parent has no files. */
export async function readBranchDetails(
  g: Git,
  found: GitBranches,
  max: number,
): Promise<Map<number, GitBranchDetail>> {
  const tip = new Map(found.branches.map((b) => [b.name, b.sha]));
  const open = found.branches
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b.name !== found.default && !b.merged)
    .slice(0, max);
  const details = new Map<number, GitBranchDetail>();
  const fromOf = (b: GitBranch) => tip.get(b.parent ?? found.default) ?? found.head;
  const tips = open.map(({ b }) => {
    const base = fromOf(b) === found.head ? b.base : fromOf(b);
    return { sha: b.sha, bases: base ? [base] : [] };
  });
  await fetchChanged(g, tips).catch(() => undefined);
  await pooled(g, open, AT_ONCE, async ({ b, i }) => {
    const against = b.parent ?? found.default;
    const from = fromOf(b);
    const read = await Promise.all([
      text(
        g,
        [
          "log",
          "-n",
          String(DETAIL_COMMITS),
          `--format=%H${SEP}%at${SEP}%an${SEP}%s`,
          `${found.head}..${b.sha}`,
        ],
        { maxBytes: 4 << 20 },
      ).catch(unlessLate),
      text(g, ["diff", "--numstat", "-M", "-z", `${from}...${b.sha}`], { maxBytes: 8 << 20 }).catch(
        unlessLate,
      ),
    ]).catch(() => null);
    if (!read) return;
    const [log, stat] = read;
    const commits = log
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha = "", at = "0", author = "", ...subject] = line.split(SEP);
        return { sha, at: Number(at) || 0, author, subject: subject.join(SEP) };
      });
    const files = parseNumstat(stat);
    details.set(i, {
      v: GIT_FORMAT,
      name: b.name,
      against,
      commits,
      commitsTotal: b.ahead,
      files: byLinesChanged(files)
        .slice(0, DETAIL_FILES)
        .map((f) => ({ path: f.path, added: f.added, removed: f.removed })),
      filesTotal: files.length,
      added: files.reduce((n, f) => n + (f.added ?? 0), 0),
      removed: files.reduce((n, f) => n + (f.removed ?? 0), 0),
    });
  });
  return details;
}
