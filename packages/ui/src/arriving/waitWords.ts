import type { NeedItem } from "@commitscape/data";
import { queryOf, type Route } from "../route";

export type Wait = {
  key: string;
  title: string;
  reason: string;
  repo: string;
  action: { label: string; href: string };
};

/** One thing that waits for a person, in words, with the one place to go to do it. */
export function waitWords(item: NeedItem): Wait {
  const to = (route: Partial<Route>) => `/gh/${item.repo}${queryOf(route)}`;
  const base = { key: item.key, repo: item.repo };
  if (item.kind === "vulnerable")
    return {
      ...base,
      title: `${item.name} has a known vulnerability`,
      reason: [
        item.version ? `You use ${item.version}.` : "",
        item.fixed ? `Fixed in ${item.fixed}.` : "No fix is out yet.",
      ]
        .filter(Boolean)
        .join(" "),
      action: { label: "See it", href: to({ screen: "deps" }) },
    };
  if (item.kind === "hotspot")
    return {
      ...base,
      title: `${item.path} lost its main owner`,
      reason: `${item.owner} has gone. You made ${item.yours} of its last ${item.commits} commits.`,
      action: { label: "See the file", href: to({ screen: "code", code: item.path }) },
    };
  const pull = {
    review: { reason: `${item.who ?? "Somebody"} asked for your review.`, label: "Review" },
    changes: { reason: `${item.who ?? "A reviewer"} asked you for changes.`, label: "Open it" },
    checks: { reason: "Its checks failed.", label: "See the checks" },
    approved: { reason: "Approved, and not merged.", label: "Open it" },
  }[item.kind];
  return {
    ...base,
    title: `#${item.number} ${item.title}`,
    reason: pull.reason,
    action: { label: pull.label, href: to({ screen: "pulls", pr: item.number }) },
  };
}

/** The line a Monday opens on: how many things wait. */
export function waitHeadline(count: number): string {
  if (count === 0) return "Nothing waits for you";
  return count === 1 ? "One thing waits for you" : `${count} things wait for you`;
}
