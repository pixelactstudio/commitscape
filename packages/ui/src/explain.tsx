import { useContext, type ReactNode } from "react";
import { HelpContext } from "./help";

/** What a number means, shown only while help is on. */
export function Explain({ children }: { children: ReactNode }) {
  const on = useContext(HelpContext);
  if (!on) return null;
  return <div className="fade rounded-e-sm border-s-3 border-accent-bg bg-accent-muted px-3 py-2 type-description [&_ul]:my-1 [&_ul]:ps-4">{children}</div>;
}

/** How a commit's Commit Kind is told, in words. */
export const KIND_WORDS =
  "The Commit Kind of each commit that is not a merge: from a conventional prefix (feat:, fix(parser):) when it has one, else from the first word of its subject once a leading scope ([DevTools], mm/slab:) is taken off (Fix, Add, Remove, Bump…), else from the files it changed (only tests, only docs, only CI or dependency files). Build is split into dependencies and CI by those files.";

/** What a Commit Scope is, in words. */
export const SCOPE_WORDS =
  "The part of the code a commit names before its message: the scope of a conventional prefix (fix(parser): gives parser) or a leading one ([DevTools] Fix…, mm/slab: fix…), in lower case.";

const RISK_WORDS = {
  hotspots:
    "A hotspot is a code file at HEAD (not prose, generated or a lockfile) changed at least 3 times in the Window, whose changes and lines are both in the top quarter of the code files changed in the Window. The list is ranked by changes times lines and shows code files; tests, docs, CI and dependency files that would be hotspots are counted beside it. The number above counts every code hotspot, however many rows are shown. Who changes it counts commits in the Window, leaving out merges, bulk commits and bots. Last changed counts the whole history. Every count here is of commits on the default branch; commits only other branches reach are left out.",
  coupling:
    "Two files are coupled when each changed at least 5 times, they changed together in at least 5 commits, and those shared commits are at least 30% of the commits that touch either file. “If the 1st changes” is how often the second file changes in the same commit as the first; “If the 2nd changes” is the reverse. Pairs where neither file is code (two test fixtures, say) are counted beside the list, not in it.",
  departed:
    "Read over the whole history, whatever the Window, because people who left own nothing in a short one. A folder is listed when it has at least 10 commits and people who are no longer active made more than half of them. Active means a commit in the 180 days before the last one in the Report. A folder inside a listed one is left out unless more of it belongs to people who left. Ranked by lines times that share.",
  islands:
    "A folder with at least 10 commits in the Window where one person, still active, made more than 80% of them: if they step away, no one else knows it. Ranked by lines at HEAD. When that person has left, the folder is under Code whose owners left instead.",
  lookup:
    "Folders with at least 10 commits in the Window are listed with their top 3 owners. A file, or a folder that is not listed, is answered from the nearest listed folder above it.",
  codeowners:
    "One rule for each folder with at least 10 commits in the Window. Its owners are the active people with at least 20% of the folder’s commits, at most 3; people with no GitHub login are left out. A rule with the same owners as the folder above it is dropped.",
} as const;

export type RiskPart = keyof typeof RISK_WORDS;

/** What a part of the Risk screen counts, with its thresholds in words, shown only while help is on; `extra` follows the words. */
export function RiskExplain({ parts, extra }: { parts: RiskPart[]; extra?: string }) {
  return <Explain>{[...parts.map((p) => RISK_WORDS[p]), ...(extra ? [extra] : [])].join(" ")}</Explain>;
}
