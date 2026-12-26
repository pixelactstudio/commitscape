import type { PullInsight } from "@commitscape/data";
import { grouped, many } from "../format";
import { capital, spelled } from "./time";

export const folderOf = (path: string): string => {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
};

export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** The names of the people the insight knows, by GitHub login, lower case. */
export function namesOf(insight: PullInsight | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const people = [
    ...(insight?.owners ?? []).map((o) => o.person),
    ...(insight?.holders ?? []).map((h) => h.person),
    ...(insight?.landed ?? []).flatMap((l) => (l.person ? [l.person] : [])),
  ];
  for (const p of people) if (p.login) out.set(p.login.toLowerCase(), p.name);
  return out;
}

export type ChangedFolder = {
  folder: string;
  files: PullInsight["files"];
  added: number;
  removed: number;
  yours: number;
  note: string;
};

/** The files a pull request changes by the folder each is in: yours first, then the folder changed most, each saying who looks after most of it. */
export function foldersOf(insight: PullInsight, you: string | null): ChangedFolder[] {
  const owners = new Map((insight.owners ?? []).map((o) => [o.path, o.person]));
  const by = new Map<string, PullInsight["files"]>();
  for (const f of insight.files) {
    const k = folderOf(f.path);
    by.set(k, [...(by.get(k) ?? []), f]);
  }
  return [...by.entries()]
    .map(([folder, files]) => {
      const held = new Map<string, { n: number; login: string | null }>();
      for (const f of files) {
        const owner = owners.get(f.path);
        if (!owner) continue;
        const seen = held.get(owner.name) ?? { n: 0, login: owner.login };
        held.set(owner.name, { ...seen, n: seen.n + 1 });
      }
      const top = [...held.entries()].sort((a, b) => b[1].n - a[1].n)[0];
      const yours = files.filter((f) => same(owners.get(f.path)?.login, you)).length;
      const note =
        yours === files.length
          ? "Yours"
          : top && top[1].n * 2 > files.length
            ? `${same(top[1].login, you) ? "You look" : `${top[0].split(" ")[0]} looks`} after most of it`
            : "";
      return {
        folder,
        files,
        added: files.reduce((n, f) => n + (f.added ?? 0), 0),
        removed: files.reduce((n, f) => n + (f.removed ?? 0), 0),
        yours,
        note,
      };
    })
    .sort(
      (a, b) =>
        Number(b.yours === b.files.length) - Number(a.yours === a.files.length) ||
        b.added + b.removed - (a.added + a.removed),
    );
}

export type NoteIcon = "hotspot" | "missing" | "yours" | "behind" | "tests" | "gone" | "island";

export type ReviewNote = {
  key: string;
  level: "act" | "watch" | "note";
  icon: NoteIcon;
  title: string;
  text: string;
};

const PERIOD: Record<string, string> = {
  "30d": " in 30 days",
  "90d": " in 90 days",
  "1y": " in 12 months",
  all: " in all",
};

const percent = (p: number) => `${Math.round(p * 100)}%`;

/** What to know before a review, the things that need somebody first. `it` starts each with "It", as a page about one pull request does. */
export function reviewNotes({
  insight,
  you,
  behind,
  mergeable,
  base,
  it = false,
}: {
  insight: PullInsight;
  you: string | null;
  behind?: number | null | undefined;
  mergeable?: "yes" | "conflicts" | "unknown" | undefined;
  base?: string | null | undefined;
  it?: boolean;
}): ReviewNote[] {
  const c = insight.companion;
  const said = (words: string) => (it ? `It ${words}` : capital(words));
  const out: ReviewNote[] = [];
  const hot = [...(c?.hotspots ?? [])].sort((a, b) => b.churn - a.churn);
  const first = hot[0];
  if (c && first) {
    const period = PERIOD[c.window] ?? "";
    const second = hot.length === 2 ? hot[1] : undefined;
    out.push({
      key: "hotspots",
      level: "watch",
      icon: "hotspot",
      title: said(`changes ${hot.length === 1 ? "a Hotspot" : `${spelled(hot.length)} Hotspots`}`),
      text: second
        ? `${nameOf(first.path)} and ${nameOf(second.path)} had ${many(first.churn + second.churn, "commit", "commits")}${period}, ${grouped(first.fixes + second.fixes)} of them fixes.`
        : `${nameOf(first.path)}${hot.length > 1 ? " first:" : " had"} ${many(first.churn, "commit", "commits")}${period}, ${grouped(first.fixes)} of them fixes.`,
    });
  }
  const missing = c?.missing ?? [];
  const partner = missing[0];
  if (partner)
    out.push({
      key: "missing",
      level: "watch",
      icon: "missing",
      title: said(
        missing.length === 1
          ? `leaves out ${nameOf(partner.partner)}`
          : `leaves out ${spelled(missing.length)} files that usually change too`,
      ),
      text: `${missing.length > 1 ? nameOf(partner.partner) : it ? "That file" : "It"} changed with ${nameOf(partner.changed)} in ${percent(partner.probability)} of commits.`,
    });
  for (const g of (c?.gone ?? []).slice(0, 2))
    out.push({
      key: `gone-${g.path}`,
      level: g.state === "gone" ? "act" : "watch",
      icon: "gone",
      title: `${nameOf(g.path)}: its main owner is ${g.state === "gone" ? "Gone" : "Quiet"}`,
      text: `${g.owner.name} wrote most of it.`,
    });
  const yours = (insight.owners ?? []).filter((o) => same(o.person.login, you)).map((o) => o.path);
  if (yours.length > 0) {
    const total = Math.max(insight.filesTotal, insight.files.length);
    const named = yours.slice(0, 2).map(nameOf).join(" and ");
    out.push({
      key: "yours",
      level: "note",
      icon: "yours",
      title: it
        ? `${capital(spelled(yours.length))} of the files ${yours.length === 1 ? "is" : "are"} yours`
        : total < yours.length
          ? `You look after ${grouped(yours.length)} of the files`
          : `You look after ${grouped(yours.length)} of its ${many(total, "file", "files")}`,
      text:
        yours.length > 2
          ? `${named} are two of them. Read those first.`
          : `${named}. Read ${yours.length === 1 ? "that" : "those"} first.`,
    });
  }
  for (const x of (c?.islands ?? []).slice(0, 1))
    out.push({
      key: `island-${x.folder}`,
      level: "watch",
      icon: "island",
      title: `${x.folder.replace(/\/$/, "") || "The root"} is a Knowledge Island`,
      text: `${x.holder.name} holds it, with ${many(x.commits, "commit", "commits")} to ${many(x.files, "file", "files")}.`,
    });
  if (behind)
    out.push({
      key: "behind",
      level: mergeable === "conflicts" ? "act" : "note",
      icon: "behind",
      title: said(`is ${many(behind, "commit", "commits")} behind ${base ?? "its base"}`),
      text:
        mergeable === "conflicts"
          ? "It conflicts with what landed since."
          : mergeable === "yes"
            ? "GitHub can still merge it cleanly."
            : "GitHub has not said whether it still merges.",
    });
  else if (mergeable === "conflicts")
    out.push({
      key: "behind",
      level: "act",
      icon: "behind",
      title: said("conflicts with its base"),
      text: "Somebody has to merge or rebase it first.",
    });
  if (c && c.tests.code_files > 0)
    out.push({
      key: "tests",
      level: c.tests.changed_tests ? "note" : "watch",
      icon: "tests",
      title: c.tests.changed_tests ? "Its tests came with it" : "No test changed with the code",
      text:
        c.tests.commits > 0
          ? `${c.tests.usual ? "As" : "Unlike"} in ${percent(c.tests.share)} of the author’s code commits.`
          : "No earlier code commits by the author to compare with.",
    });
  return out;
}
