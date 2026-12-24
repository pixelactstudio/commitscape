import { DAY, MONTHS, count, num } from "../drawings/format";
import { dayAt } from "../format";

const WINDOWS: Record<string, string> = {
  "30d": "in 30 days",
  "90d": "in 90 days",
  "1y": "in 12 months",
  all: "in all of its history",
};

/** A Window as words that follow a count on the pages of files: "in 12 months". */
export const spanWords = (window: string): string => WINDOWS[window] ?? "in these dates";

/** How a commit that no number counts is told, since a number of commits leaves out the ones that changed very many files at once. */
export const BIG_COMMITS = "commits that changed very many files at once";

const WINDOW_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The first second of a Window, or null when it starts with the history. A range of dates starts where `from` says. */
export function windowStart(window: string, anchor: number, from?: number): number | null {
  if (from !== undefined) return from;
  const days = WINDOW_DAYS[window];
  return days === undefined ? null : anchor - days * 86_400;
}

/** Whether a file or folder that no counted commit touched in a Window was touched in it all the same, by commits that changed very many files at once: the last commit that touched it falls in the Window. */
export const onlyBigCommits = (
  counted: number | null,
  last: number | null,
  since: number | null,
): boolean => counted === 0 && last !== null && (since === null || last >= since);

export const columnWords = (window: string): string =>
  window === "1y"
    ? "12 months"
    : window === "90d"
      ? "90 days"
      : window === "30d"
        ? "30 days"
        : "Over time";

const LANGUAGES: Record<string, string> = {
  typescript: "TypeScript",
  tsx: "TSX",
  javascript: "JavaScript",
  jsx: "JSX",
  rust: "Rust",
  python: "Python",
  go: "Go",
  java: "Java",
  kotlin: "Kotlin",
  swift: "Swift",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  "objective-c": "Objective-C",
  ruby: "Ruby",
  php: "PHP",
  css: "CSS",
  scss: "SCSS",
  html: "HTML",
  json: "JSON",
  jsonc: "JSON",
  yaml: "YAML",
  toml: "TOML",
  xml: "XML",
  markdown: "Markdown",
  mdx: "MDX",
  shellscript: "Shell",
  bash: "Shell",
  sql: "SQL",
  vue: "Vue",
  svelte: "Svelte",
  docker: "Dockerfile",
  dockerfile: "Dockerfile",
  text: "Text",
};

export const languageName = (lang: string): string =>
  LANGUAGES[lang] ?? (lang ? `${lang[0]!.toUpperCase()}${lang.slice(1)}` : "Text");

/** A day as "8 December", with its year when it is not this one, on a clock `offset` minutes east of UTC. */
export function dayWords(seconds: number, now: number, offset = 0): string {
  const d = new Date(dayAt(seconds, offset) * DAY);
  const words = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === new Date(dayAt(now, offset) * DAY).getUTCFullYear()
    ? words
    : `${words} ${d.getUTCFullYear()}`;
}

/** When something last changed, as a table says it: "today", "yesterday", "8 December". */
export function lastWords(at: number | null, now: number, offset = 0): string {
  if (at === null) return "never";
  const days = dayAt(now, offset) - dayAt(at, offset);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : dayWords(at, now, offset);
}

/** How long ago a line was written: "yesterday", "6 weeks ago", "14 months ago", "March 2024". */
export function ago(at: number, now: number, offset = 0): string {
  const days = dayAt(now, offset) - dayAt(at, offset);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30.44)} months ago`;
  const d = new Date(dayAt(at, offset) * DAY);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `ago`, with "in" before a month and year so that it follows "was": "was 6 weeks ago", "was in March 2024". */
export function agoIn(at: number, now: number, offset = 0): string {
  const words = ago(at, now, offset);
  return /^[A-Za-z]+ \d{4}$/.test(words) ? `in ${words}` : words;
}

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

const ORDINAL = ["", "", "second", "third", "fourth", "fifth"];

/** The sentence under a file's name: how long it is, and how much it changed beside the others. A file that no counted commit touched says so, and when commits of very many files at once did. `uncounted` says its history holds such commits, which the count leaves out. */
export function fileSentence(of: {
  lines: number | null;
  language: string;
  window: string;
  commits: number | null;
  rank: number | null;
  last: number | null;
  since: number | null;
  now: number;
  offset?: number;
  uncounted?: boolean;
}): string {
  const span = spanWords(of.window);
  const size =
    of.lines === null
      ? `${of.language}. Its lines are not counted.`
      : `${count(of.lines, "line")} of ${of.language}.`;
  if (of.commits === null) return size;
  if (of.commits === 0) {
    if (of.last === null) return `${size} It did not change ${span}.`;
    const when = agoIn(of.last, of.now, of.offset);
    if (onlyBigCommits(0, of.last, of.since))
      return of.since === null
        ? `${size} Only ${BIG_COMMITS} ever touched it, the last one ${when}.`
        : `${size} Only ${BIG_COMMITS} touched it ${span}, the last one ${when}.`;
    return `${size} It did not change ${span}. The last commit that touched it was ${when}.`;
  }
  const rank =
    of.rank === null || of.rank > 5 || of.commits < 2
      ? ""
      : of.rank === 1
        ? ", more than any other file"
        : `, the ${ORDINAL[of.rank]} most of any file`;
  const left = of.uncounted ? ` That leaves out ${BIG_COMMITS}.` : "";
  return `${size} It changed ${of.commits === 1 ? "once" : `${num(of.commits)} times`} ${span}${rank}.${left}`;
}
