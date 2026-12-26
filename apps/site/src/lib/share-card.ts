import { addressOf, type DrawnKind } from "@commitscape/ui";

const CARD_OF: Record<string, DrawnKind> = {
  universe: "land",
  code: "land",
  risk: "land",
  activity: "repository",
  commits: "repository",
  releases: "release",
  pulls: "repo-numbers",
  branches: "repo-numbers",
  issues: "repo-numbers",
  digest: "repo-numbers",
  deps: "repo-numbers",
  vitals: "repo-numbers",
};

/** The Card nearest to what a Report's page shows, by the page's query: its kind, and the file that draws it. */
export function shareCard(search: string): { kind: DrawnKind; file: string } {
  const query = new URLSearchParams(search);
  const kind = CARD_OF[query.get("screen") ?? ""] ?? "people";
  const tag = kind === "release" ? query.get("tag") : null;
  return { kind, file: `${addressOf(kind)}.png${tag ? `?tag=${encodeURIComponent(tag)}` : ""}` };
}
