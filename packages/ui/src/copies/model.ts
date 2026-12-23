import type { Copy } from "@commitscape/data";
import { twelveMonths, type Twelve } from "../person/profile/model";
import { firstName } from "../person/words";

export type CopyOf<K extends Copy["kind"]> = Extract<Copy, { kind: K }>;

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const takenWords = (n: number) =>
  n === 0
    ? ""
    : ` ${n === 1 ? "One repository" : `${n} repositories`} in it ${n === 1 ? "is" : "are"} no longer public and left out.`;

/** The line under a Copy that says what it holds and the day it was made. */
export function copyFoot({ kind, at, takenOut }: Pick<Copy, "kind" | "at" | "takenOut">): string {
  const what = kind === "versus" ? "Public work of both" : "Public work only";
  return `${what}, as it was on ${DAY.format(new Date(at * 1000))}.${takenWords(takenOut)}`;
}

const HOW_MANY = ["", "one", "two", "three", "four"];

/** What the page bar calls a Copy. */
export function copyTitle(copy: Copy): string {
  switch (copy.kind) {
    case "profile":
      return copy.profile.identity.name ?? copy.profile.identity.login;
    case "versus":
      return "Versus";
    case "compare":
      return `Comparing ${HOW_MANY[copy.reports.length] ?? copy.reports.length} repositories`;
    case "work":
      return "Proof of work";
    default:
      return copy.title;
  }
}

/** The one reason to sign in that a Copy gives somebody without an account. */
export function copyReason(copy: Copy): string | undefined {
  switch (copy.kind) {
    case "profile": {
      const name = copy.profile.identity.name ?? copy.profile.identity.login;
      return `Put your own year beside ${firstName(name)}’s, and see where you both work.`;
    }
    case "versus":
      return "Put your own year beside one of theirs.";
    case "org":
      return `See yourself in ${copy.title}: your commits in blue, and what waits for you.`;
    default:
      return undefined;
  }
}

/** The last twelve months of a copied Profile, as they were counted the day it was made. */
export function copiedTwelve({ profile, windows, at }: CopyOf<"profile">): Twelve {
  const year = windows.find((w) => w.span === "1y");
  return twelveMonths(
    profile.calendar,
    profile.months,
    year ? { commits: year.commits, reviews: year.reviews } : null,
    at,
  );
}
