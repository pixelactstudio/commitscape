import type { PullFile, PullFileNote, PullFiles, PullHeader, PullInsight } from "@commitscape/data";
import { many } from "../format";
import type { PatchRow } from "../commits/patch";

export const OPEN_UP_TO = 400;
export const MOST_LINES = 200;

/** The id of the section of one file on the Changes tab, so a list elsewhere can link to its place. */
export const changeAnchor = (index: number): string => `change-${index}`;

/** The files of the pages read so far, in the order GitHub gave them, each once. */
export function filesOfPages(pages: PullFiles[] | undefined): PullFile[] {
  const seen = new Map<string, PullFile>();
  for (const page of pages ?? []) for (const f of page.files) seen.set(f.path, f);
  return [...seen.values()];
}

/** True when the last Build holds none of the files of a pull request that changes some, so GitHub is the only place to read them from. */
export const filesUnknown = (h: PullHeader, insight: PullInsight | null | undefined): boolean =>
  insight?.files.length === 0 && ((h.changedFiles ?? 0) > 0 || h.additions + h.deletions > 0);

const LOCK =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|go\.sum|flake\.lock|Podfile\.lock|packages\.lock\.json|mix\.lock|pubspec\.lock)$/;

const GENERATED =
  /(\.min\.(js|css)$|\.(generated|gen)\.[a-z]+$|\.pb\.go$|\.snap$|\.map$|(^|\/)(dist|vendor|node_modules|__generated__|generated)\/)/i;

export type Folded = { folded: boolean; word: string | null };

/** The lines a file changed, added and removed together. */
export const linesOf = (f: Pick<PullFile, "added" | "removed">): number => f.added + f.removed;

/** Whether a file starts folded, and the word that says why: a lockfile, a generated file, or one with more changed lines than a person reads in one go; a file GitHub sent no lines for says so and has nothing to fold. */
export function foldOf(f: PullFile): Folded {
  if (f.patch === null) {
    const none = linesOf(f) === 0;
    return {
      folded: true,
      word: none
        ? f.status === "renamed" && f.old
          ? `Renamed from ${f.old}. No line changed.`
          : "No line changed."
        : "GitHub leaves these lines out: the diff of this file, or of the whole pull request, is over its size limit.",
    };
  }
  if (LOCK.test(f.path)) return { folded: true, word: "A lockfile, folded." };
  if (GENERATED.test(f.path)) return { folded: true, word: "A generated file, folded." };
  if (linesOf(f) > OPEN_UP_TO)
    return { folded: true, word: `${many(linesOf(f), "line", "lines")} changed, folded.` };
  return { folded: false, word: null };
}

export type Thread = { root: PullFileNote; replies: PullFileNote[] };

/** The notes of a review on one file as threads, each a first note and the answers to it in the order written, the threads by when they began. */
export function threadsOf(notes: readonly PullFileNote[], path: string): Thread[] {
  const own = notes.filter((n) => n.path === path).sort((a, b) => a.at.localeCompare(b.at));
  const roots = own.filter((n) => n.replyTo === null || !own.some((o) => o.id === n.replyTo));
  return roots.map((root) => ({
    root,
    replies: own.filter((n) => n.replyTo === root.id),
  }));
}

export type Anchored = { at: Map<number, Thread[]>; loose: Thread[] };

/** Where each thread sits in a patch's rows: after the row of the line it is on, an old line for the removed side and a new one for the other; the threads whose line is not in the patch are loose. */
export function anchorsOf(rows: readonly PatchRow[], threads: readonly Thread[]): Anchored {
  const at = new Map<number, Thread[]>();
  const loose: Thread[] = [];
  for (const t of threads) {
    const line = t.root.line;
    const found =
      line === null
        ? -1
        : rows.findIndex(
            (r) =>
              r.type === "line" &&
              (t.root.side === "old" ? r.kind === "removed" && r.old === line : r.new === line),
          );
    if (found < 0) loose.push(t);
    else at.set(found, [...(at.get(found) ?? []), t]);
  }
  return { at, loose };
}

/** The lines of a patch's rows as one text, a line to a row, for a syntax highlighter; the rows that are not lines are left out. */
export function textOf(rows: readonly PatchRow[]): string {
  return rows.flatMap((r) => (r.type === "line" ? [r.text] : [])).join("\n");
}
