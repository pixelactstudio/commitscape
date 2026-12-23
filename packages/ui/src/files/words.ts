import { DAY, MONTHS, count, num } from "../drawings/format";

const WINDOWS: Record<string, string> = {
  "30d": "in 30 days",
  "90d": "in 90 days",
  "1y": "in 12 months",
  all: "in all of its history",
};

/** A Window as words that follow a count on the pages of files: "in 12 months". */
export const spanWords = (window: string): string => WINDOWS[window] ?? "in these dates";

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

const dayNumber = (seconds: number) => Math.floor(seconds / 86_400);

/** A day as "8 December", with its year when it is not this one. */
export function dayWords(seconds: number, now: number): string {
  const d = new Date(dayNumber(seconds) * DAY);
  const words = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === new Date(now * 1000).getUTCFullYear()
    ? words
    : `${words} ${d.getUTCFullYear()}`;
}

/** When something last changed, as a table says it: "today", "yesterday", "8 December". */
export function lastWords(at: number | null, now: number): string {
  if (at === null) return "never";
  const days = dayNumber(now) - dayNumber(at);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : dayWords(at, now);
}

/** How long ago a line was written: "yesterday", "6 weeks ago", "14 months ago", "March 2024". */
export function ago(at: number, now: number): string {
  const days = dayNumber(now) - dayNumber(at);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30.44)} months ago`;
  const d = new Date(at * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

const ORDINAL = ["", "", "second", "third", "fourth", "fifth"];

/** The sentence under a file's name: how long it is, and how much it changed beside the others. */
export function fileSentence(of: {
  lines: number | null;
  language: string;
  window: string;
  commits: number | null;
  rank: number | null;
}): string {
  const span = spanWords(of.window);
  const size =
    of.lines === null
      ? `${of.language}. Its lines are not counted.`
      : `${count(of.lines, "line")} of ${of.language}.`;
  if (of.commits === null) return size;
  if (of.commits === 0) return `${size} It did not change ${span}.`;
  const rank =
    of.rank === null || of.rank > 5 || of.commits < 2
      ? ""
      : of.rank === 1
        ? ", more than any other file"
        : `, the ${ORDINAL[of.rank]} most of any file`;
  return `${size} It changed ${of.commits === 1 ? "once" : `${num(of.commits)} times`} ${span}${rank}.`;
}
