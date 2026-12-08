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

/** What the default branch (the Mainline) is and what counts it, in words. */
export const MAINLINE_WORDS =
  "Every number counts the default branch only: the commits HEAD reaches. Commits only other branches or tags reach are left out of totals, people, Windows, Maintainers, ownership, changes, coupling, Risk and CODEOWNERS, and the Overview says how many it left out. Releases, Branches and pull requests read every commit, and a commit can still be looked up by its sha.";

/** What Active, Quiet and Gone mean, in words. */
export const PRESENCE_WORDS =
  "Each person is Active with a commit on the default branch in the 180 days up to the end of the Window, Quiet when their last one is 180 to 365 days before it, and Gone with none in 365 days. Merges do not count, and bots are never listed.";

/** How Hotspots are ranked, in words. */
export const HOTSPOT_RANKING_WORDS =
  "Hotspots are ranked by changes times lines by default, or by changes times complexity (the file's total indentation, a stand-in for how hard it is to read) when ranked by complexity.";

/** How the Risk map names an area of code, in words. */
export const AREA_WORDS =
  "An area is one folder, never the root. Where a folder right inside a listed one holds at least 80% of its lines and has the same verdict, only the inner one is listed, and a folder inside a listed area is never listed again.";

const RELEASE_WORDS = {
  range:
    "A release is the commits its tag reaches that its base does not, merges left out, followed by ancestry, so a patch tag on a release branch off the default branch has its own range. Its base is by default the stable tag of the same family with the highest version below its own that it reaches; a tag with no base brings every commit it reaches. A first-time contributor made no commit the base reaches.",
  family:
    "Tags are sorted into families by the text before their version: v19.1.0 and 15.2.0 are the plain family, eslint-plugin-react-hooks@7.1.1 is its package's own. The main family is the plain one when there is one, else the one with the most stable tags, and is listed by default.",
  channel:
    "A tag is stable, or a pre-release when its version has a part after its numbers (-rc.1, -beta, -canary) or is all zeros. Only stable tags are default bases unless a pre-release base is asked for, and stable tags are listed by default. A tag's line is its major and minor number (19.1); its step is major, minor or patch from its base.",
  events:
    "A release event is a stable tag of the main family, with every such tag less than 24 hours after the one before it in the same event, so patch tags pushed together on several lines count once. The typical gap is the median gap between events.",
  released:
    "Released in is the first release that holds a commit, by ancestry: the oldest stable tag of the main family that reaches it, and the oldest tag of any family or channel beside it.",
  unreleased:
    "Unreleased work is the commits on the default branch since the newest stable tag of the main family, with how long the oldest of them has waited.",
} as const;

export type ReleasePart = keyof typeof RELEASE_WORDS;

/** What a part of the Releases screen counts, in words, shown only while help is on; `extra` follows the words. */
export function ReleaseExplain({ parts, extra }: { parts: ReleasePart[]; extra?: string }) {
  return <Explain>{[...parts.map((p) => RELEASE_WORDS[p]), ...(extra ? [extra] : [])].join(" ")}</Explain>;
}

const RISK_WORDS = {
  hotspots:
    "A hotspot is a code file at HEAD (not prose, generated or a lockfile) changed at least 3 times in the Window, whose changes and lines are both in the top quarter of the code files changed in the Window. The list is ranked by changes times lines, or by changes times complexity (the file's total indentation, a stand-in for how hard it is to read) when asked, and shows code files; tests, docs, CI and dependency files that would be hotspots are counted beside it. The number above counts every code hotspot, however many rows are shown. Who changes it counts commits in the Window, leaving out merges, bulk commits and bots. Last changed counts the whole history. Every count here is of commits on the default branch; commits only other branches reach are left out.",
  coupling:
    "Two files are coupled when each changed at least 5 times, they changed together in at least 5 commits, and those shared commits are at least 15% of the commits that touch either file. A pair is strong from 50%, moderate from 30% and weak from 15%; weak pairs are hidden unless you ask for them. “If the 1st changes” is how often the second file changes in the same commit as the first; “If the 2nd changes” is the reverse. Pairs where neither file is code (two test fixtures, say) are counted beside the list, not in it. Pairs across folders and pairs in one folder are listed apart; a pair is a test with its source when one is a test named after the other. Three or more files that all change together (every two at 80% or more) are one group, not a run of pairs. For one file, what it changes with is read from its own commits: each file in at least 5 and 15% of them.",
  departed:
    "Read over the whole history, whatever the Window, because people who left own nothing in a short one. Each person is Active (a commit on the default branch in the 180 days up to the Report’s anchor), Quiet (their last one 180 to 365 days before it) or Gone (none in 365 days). A folder is listed when it has at least 10 commits and Gone people made more than half of them; the share by Quiet people is shown beside it. The root is never listed. Where a folder right inside a listed one holds at least 80% of its lines and is listed too, only the inner one is shown, and a folder inside a listed one is never listed again, so one area is one row. Ranked by lines times that share.",
  quiet:
    "Folders not listed under Code whose owners left where Quiet and Gone people together made more than half of the commits, over the whole history: their owners may be leaving, or only resting. Quiet means a last commit on the default branch 180 to 365 days before the Report’s anchor. Ranked by lines times that share.",
  islands:
    "A folder with at least 10 commits in the Window where one person, still Active, made more than 80% of them: if they step away, no one else knows it. Ranked by lines at HEAD. When that person has left, the folder is under Code whose owners left instead.",
  lookup:
    "Folders with at least 10 commits in the Window are listed with their top 3 owners. A file, or a folder that is not listed, is answered from the nearest listed folder above it.",
  codeowners:
    "One rule for each folder with at least 10 commits in the Window; when no folder has that many, the rules come from the whole history and the file says so. Its owners are the Active people (a commit in the last 180 days) with at least 20% of the folder’s commits, at most 3; people with no GitHub login are left out. A rule with the same owners as the folder above it is dropped. A file with no rule says why in its header.",
} as const;

export type RiskPart = keyof typeof RISK_WORDS;

/** What a part of the Risk screen counts, with its thresholds in words, shown only while help is on; `extra` follows the words. */
export function RiskExplain({ parts, extra }: { parts: RiskPart[]; extra?: string }) {
  return <Explain>{[...parts.map((p) => RISK_WORDS[p]), ...(extra ? [extra] : [])].join(" ")}</Explain>;
}
