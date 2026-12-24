import type { BlameRange, GitPerson } from "@commitscape/data";
import type { Part, Run } from "../drawings";
import { dayAt } from "../format";
import { ago, firstName } from "./words";

export function linesOf(text: string): string[] {
  const all = text.split(/\r?\n/);
  if (all.length > 1 && all[all.length - 1] === "") all.pop();
  return all;
}

const DECLARED =
  /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:(?:async|abstract|final|static|unsafe|public|private|protected|internal|open|data|sealed)\s+)*(?:function\*?|class|interface|type|enum|struct|trait|mod|fn|def|fun|module|namespace|protocol|object|extension|record)\s+([A-Za-z_$][\w$]*)/;
const METHOD = /^func\s*(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/;
const BOUND =
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/;
const IMPL = /^impl(?:\s*<[^>]*>)?\s+([\w:]+)/;
const HEADING = /^#{1,3}\s+(.+?)\s*#*$/;
const PROSE = new Set(["markdown", "mdx"]);

const nameOf = (line: string, prose: boolean): string | null => {
  if (prose) return HEADING.exec(line)?.[1] ?? null;
  return (
    (DECLARED.exec(line) ?? METHOD.exec(line) ?? BOUND.exec(line) ?? IMPL.exec(line))?.[1] ?? null
  );
};

/** The parts a file names at its left edge: its declarations, or a Markdown file's headings. Fewer than two are not worth a map. */
export function partsOf(lines: readonly string[], lang: string): Part[] {
  const prose = PROSE.has(lang);
  const parts: Part[] = [];
  let fence = false;
  lines.forEach((line, from) => {
    if (prose && line.startsWith("```")) fence = !fence;
    if (fence) return;
    const name = nameOf(line, prose);
    if (name) parts.push({ name, from });
  });
  if (parts.length < 2) return [];
  if (parts[0]!.from > 0) parts.unshift({ name: "top of the file", from: 0 });
  return parts;
}

/** The part a line is in. */
export function partAt(parts: readonly Part[], line: number): Part | null {
  let found: Part | null = null;
  for (const p of parts) if (p.from < line) found = p;
  return found;
}

/** The lines the address chooses, as first and last, or null. */
export function chosenLines(
  line: number | undefined,
  end: number | undefined,
  total: number,
): [number, number] | null {
  if (line === undefined || line < 1 || line > total) return null;
  const other = end === undefined ? line : Math.min(total, Math.max(1, end));
  return [Math.min(line, other), Math.max(line, other)];
}

export type Mode = "year" | "who" | "plain";

export type Legend = { label: string; token: string };

export type Painted = {
  /** The token of each line, from line 1, null where blame says nothing. */
  tones: (string | null)[];
  legend: Legend[];
  runs: Run[];
};

const eachLine = <T>(
  ranges: readonly BlameRange[],
  total: number,
  of: (r: BlameRange) => T,
): (T | null)[] => {
  const out: (T | null)[] = new Array(total).fill(null);
  for (const r of ranges)
    for (let i = Math.max(1, r.from); i <= Math.min(total, r.to); i++) out[i - 1] = of(r);
  return out;
};

const runsOf = (tones: readonly (string | null)[]): Run[] => {
  const runs: Run[] = [];
  for (const tone of tones) {
    const token = tone ?? "data-track";
    const last = runs.at(-1);
    if (last && last.token === token) last.lines++;
    else runs.push({ lines: 1, token });
  }
  return runs;
};

const painted = (tones: (string | null)[], legend: Legend[]): Painted => ({
  tones,
  legend,
  runs: runsOf(tones),
});

const yearOf = (seconds: number, offset: number) =>
  new Date(dayAt(seconds, offset) * 86_400_000).getUTCFullYear();

const STEPS = [6, 5, 4, 3, 2, 1];

/** Lines by the year they were written: the newest year strongest, the years past the sixth together. */
export function byYear(ranges: readonly BlameRange[], total: number, offset = 0): Painted {
  const years = eachLine(ranges, total, (r) => yearOf(r.at, offset));
  const found = [...new Set(years.filter((y): y is number => y !== null))].sort((a, b) => b - a);
  const step = (year: number) => STEPS[Math.min(found.indexOf(year), STEPS.length - 1)]!;
  const legend = found.slice(0, STEPS.length).map((year, i) => ({
    label: i === STEPS.length - 1 && found.length > STEPS.length ? `${year} and before` : `${year}`,
    token: `data-amount-${STEPS[i]}`,
  }));
  return painted(
    years.map((y) => (y === null ? null : `data-amount-${step(y)}`)),
    legend,
  );
}

/** The share of the lines written in the year of `now`, or null when blame says nothing. */
export function thisYear(
  ranges: readonly BlameRange[],
  total: number,
  now: number,
  offset = 0,
): number | null {
  const years = eachLine(ranges, total, (r) => yearOf(r.at, offset)).filter((y) => y !== null);
  if (!years.length) return null;
  const year = yearOf(now, offset);
  return years.filter((y) => y === year).length / years.length;
}

const keyOf = (p: GitPerson) => p.login?.toLowerCase() ?? p.name;

/** Lines by who last wrote them: you in your colour, the others stronger the more they wrote, past the fifth together. */
export function byWho(
  ranges: readonly BlameRange[],
  total: number,
  isYou: (p: GitPerson) => boolean,
): Painted {
  const who = eachLine(ranges, total, (r) => r.person);
  const count = new Map<string, { person: GitPerson; lines: number }>();
  for (const p of who) {
    if (!p) continue;
    const seen = count.get(keyOf(p)) ?? { person: p, lines: 0 };
    seen.lines++;
    count.set(keyOf(p), seen);
  }
  const most = [...count.values()].sort((a, b) => b.lines - a.lines);
  const you = most.find((m) => isYou(m.person));
  const others = most.filter((m) => m !== you);
  const tone = new Map<string, string>();
  const legend: Legend[] = [];
  if (you) {
    tone.set(keyOf(you.person), "data-you");
    legend.push({ label: "You", token: "data-you" });
  }
  others.slice(0, 5).forEach((m, i) => {
    tone.set(keyOf(m.person), `data-amount-${STEPS[i]}`);
    legend.push({ label: m.person.name, token: `data-amount-${STEPS[i]}` });
  });
  if (others.length > 5) legend.push({ label: `${others.length - 5} others`, token: "data-rest" });
  return painted(
    who.map((p) => (p === null ? null : (tone.get(keyOf(p)) ?? "data-rest"))),
    legend,
  );
}

export type Note = { line: number; words: string; title: string; sha: string };

/** Who wrote what, at the first line of each run whose writer or month differs from the run before. */
export function notesOf(
  ranges: readonly BlameRange[],
  now: number,
  isYou: (p: GitPerson) => boolean,
  offset = 0,
): Note[] {
  let before = "";
  const notes: Note[] = [];
  for (const r of [...ranges].sort((a, b) => a.from - b.from)) {
    const d = new Date(dayAt(r.at, offset) * 86_400_000);
    const key = `${keyOf(r.person)} ${d.getUTCFullYear()} ${d.getUTCMonth()}`;
    if (key === before) continue;
    before = key;
    const name = isYou(r.person) ? "You" : firstName(r.person.name);
    notes.push({
      line: r.from,
      words: `${name}, ${ago(r.at, now, offset)}`,
      title: `${r.subject}. ${r.person.name}, ${r.sha.slice(0, 7)}`,
      sha: r.sha,
    });
  }
  return notes;
}
