import { useSuspenseQuery } from "@tanstack/react-query";
import type { Params, PullStatsAsk, PullWindow } from "@commitscape/data";
import { gitKey, useGitOptional } from "../../git/source";
import type { Reviewing, Reviewers } from "./ReviewsPane";
import * as to from "../../to";
import { useTo } from "../../kit/link";
import { useReader } from "../reader";

const DAY = 86_400;

const DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

/** The Window the params name, and when it starts in Unix seconds; null for all time. */
export function spanOf(params: Params, anchor: number): { window: string; since: number | null } {
  if (params.from !== undefined || params.to !== undefined)
    return { window: "range", since: params.from === undefined ? null : Number(params.from) };
  const window = String(params.window ?? "all");
  const days = DAYS[window];
  return { window, since: days === undefined ? null : anchor - days * DAY };
}

const WINDOWS: readonly string[] = ["30d", "90d", "1y", "all"];

export function askOf(params: Params): PullStatsAsk {
  if (params.from !== undefined || params.to !== undefined)
    return {
      ...(params.from === undefined ? {} : { from: Math.floor(Number(params.from) / DAY) }),
      ...(params.to === undefined ? {} : { to: Math.floor(Number(params.to) / DAY) }),
    };
  const window = String(params.window ?? "all");
  return { window: (WINDOWS.includes(window) ? window : "all") as PullWindow };
}

/** Who reviewed whom over the Window, where the Site has the pull requests; a failure is a value. */
export function useReviews(params: Params): Reviewing {
  const git = useGitOptional();
  const ask = askOf(params);
  const read = git?.reviewPairs;
  const { data } = useSuspenseQuery({
    queryKey: git
      ? gitKey(git, "review-pairs", JSON.stringify(ask))
      : ["git", "none", "review-pairs"],
    queryFn: (): Promise<{ found: Reviewing }> =>
      read
        ? read(ask).then(
            (found) => ({ found }),
            () => ({ found: "failed" as const }),
          )
        : Promise.resolve({ found: null }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data.found;
}

/** How the reviews' logins read as people, and where each square leads. */
export function useReviewers(names: ReadonlyMap<string, string>): Reviewers {
  const reader = useReader();
  const { href } = useTo();
  return {
    nameOf: (login) =>
      login.toLowerCase() === reader.login ? "You" : (names.get(login.toLowerCase()) ?? login),
    isYou: (login) => login.toLowerCase() === reader.login,
    href: (reviewer, author) =>
      href({ screen: "pulls", state: "merged", author, reviewer }),
  };
}

export function usePersonLinks() {
  const { go, href } = useTo();
  return {
    href: (id: number) => href(to.person(id)),
    onOpen: (id: number) => go(to.person(id)),
    folder: (path: string) => href(to.folder(path)),
  };
}
