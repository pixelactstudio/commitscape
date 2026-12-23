import type { Lately, NextMost, PartLand } from "@commitscape/data";
import { grouped } from "../../format";
import { capital, firstName, spelled } from "../people/words";

export type Subject = { name: string; you: boolean };

const call = (who: Subject) => (who.you ? "You" : firstName(who.name));

const theirs = (who: Subject) => (who.you ? "your" : `${firstName(who.name)}’s`);

export function looksAfter(who: Subject, parts: number, files: number, repo: string): string {
  const does = who.you ? "look" : "looks";
  if (parts > 0)
    return `${call(who)} ${does} after ${grouped(parts)} ${parts === 1 ? "part" : "parts"} of ${repo}`;
  if (files > 0)
    return `${call(who)} ${who.you ? "are" : "is"} the main owner of ${grouped(files)} ${files === 1 ? "file" : "files"}`;
  return `${call(who)} ${does} after no part of ${repo} yet`;
}

/** What the person would leave behind: the one who knows most of their parts next. */
export function without(
  who: Subject,
  active: boolean,
  parts: readonly PartLand[],
  total: number,
  next: NextMost | null,
  nextIsYou: boolean,
): string {
  if (!next) return `Nobody else Active knows ${theirs(who)} ${total === 1 ? "part" : "parts"}`;
  const to = nextIsYou ? "you" : firstName(next.person.name);
  const count =
    total === 1
      ? (parts[0]?.part.folder ?? "it")
      : next.parts === total
        ? `all ${spelled(total)}`
        : `${spelled(next.parts)} of the ${spelled(total)}`;
  if (active)
    return `Without ${who.you ? "you" : firstName(who.name)}, ${count} would fall to ${to}`;
  const knows = nextIsYou ? "know" : "knows";
  return total === 1
    ? `${capital(to)} ${knows} ${theirs(who)} part next`
    : `${capital(to)} ${knows} ${next.parts === total ? `all ${spelled(total)}` : `${spelled(next.parts)} of`} ${theirs(who)} ${next.parts === total ? "parts" : `${spelled(total)} parts`} next`;
}

export function latelyTitle(who: Subject, lately: Lately): string {
  if (lately.of === 0) return "Nobody committed in the last four weeks";
  if (lately.commits === 0) return `${call(who)} made no commit in the last four weeks`;
  return `${call(who)} made ${Math.round(lately.share * 100)}% of the commits in the last four weeks`;
}

export type Band = { upTo: number; words: string; tone: string; swatch: string };

/** The groups a file's commits fall in: none, a few, more and the most, with the words of each. */
export function changeBands(most: number): Band[] {
  const [a, b] = most <= 40 ? [7, 14] : [Math.round(most * 0.18), Math.round(most * 0.35)];
  return [
    { upTo: 0, words: "None", tone: "data-ground", swatch: "bg-data-ground" },
    { upTo: a, words: `1 to ${a}`, tone: "data-amount-2", swatch: "bg-data-amount-2" },
    { upTo: b, words: `${a + 1} to ${b}`, tone: "data-amount-4", swatch: "bg-data-amount-4" },
    {
      upTo: Infinity,
      words: most > b ? `${b + 1} to ${most}` : `${b + 1} and more`,
      tone: "data-amount-6",
      swatch: "bg-data-amount-6",
    },
  ];
}
