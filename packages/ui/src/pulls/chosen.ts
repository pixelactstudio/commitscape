import type { BoardPull, PullBoard } from "@commitscape/data";
import { pullReviewFilterOf, pullSizeFilterOf, pullSortOf } from "../git/ask";
import type { Route } from "../route";
import { FIRST_SHOWN, groupsOf, isFiltered, matches, type BoardFilter } from "./board";

/** The rows of the board in the order chosen above them. */
export const sorted = (rows: BoardPull[], sort: string): BoardPull[] => {
  const by: Record<string, (a: BoardPull, b: BoardPull) => number> = {
    created: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    updated: (a, b) => b.updatedAt - a.updatedAt,
    size: (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
    comments: (a, b) => (b.comments ?? -1) - (a.comments ?? -1),
  };
  const order = by[sort];
  return order ? [...rows].sort(order) : rows;
};

/** The pull request the side panel shows when the address names none: the first row on the page. */
export function firstShown(board: PullBoard, filter: BoardFilter, sort: string): number | null {
  const rows = board.rows.filter((r) => matches(r, filter, board.at));
  if (sort !== "acts") return sorted(rows, sort)[0]?.number ?? null;
  return groupsOf(rows).find((g) => FIRST_SHOWN[g.group] > 0)?.rows[0]?.number ?? null;
}

export function filterOf(route: Route): BoardFilter {
  return {
    q: route.q,
    author: route.author,
    reviewer: route.reviewer,
    label: route.label,
    size: pullSizeFilterOf(route.size),
    review: pullReviewFilterOf(route.review),
    stale: route.stale === "1" ? true : undefined,
    draft: route.draft === "yes" ? true : route.draft === "no" ? false : undefined,
  };
}

/** Whether an address filters or orders the open pull requests, which takes every row of the board. */
export const asksWhole = (route: Route): boolean =>
  isFiltered(filterOf(route)) || (pullSortOf(route.by) ?? "acts") !== "acts";

/** The open pull request the side panel shows: the one the address names, else the first of the list. */
export const chosenOpen = (board: PullBoard, route: Route): number | null =>
  route.id === 0
    ? null
    : (route.id ?? firstShown(board, filterOf(route), pullSortOf(route.by) ?? "acts"));
