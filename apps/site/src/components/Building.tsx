import type { ReactNode } from "react";
import type { BuildProgress, Facts, Lookup } from "@commitscape/data";
import { date, grouped } from "@commitscape/ui";
import { useNow } from "@commitscape/ui/ds";
import { FirstRead, type FirstReadProblem } from "@commitscape/ui/arriving";
import { leftOf } from "#/lib/build";

export type BuildProblem = {
  kind: "error" | "empty";
  title: string;
  text?: ReactNode;
  action?: { label: string; onClick?: () => void; href?: string } | undefined;
};

function releasedWords(at: string | null | undefined, now: number): string {
  if (!at) return "latest release";
  const then = Math.floor(Date.parse(at) / 1000);
  const days = Math.floor((now - then) / 86_400);
  if (days < 1) return "released today";
  if (days < 30) return `released ${days} ${days === 1 ? "day" : "days"} ago`;
  return `released ${date(then)}`;
}

function factsOf(facts: Facts | null, now: number) {
  if (!facts) return { facts: [], about: [] };
  const language = facts.languages.slice().sort((a, b) => b.bytes - a.bytes)[0]?.name;
  const release = facts.releases[0];
  return {
    facts: [
      ...(language ? [{ value: language, label: "mostly" }] : []),
      ...(facts.license ? [{ value: facts.license, label: "licence" }] : []),
      { value: grouped(facts.stars), label: facts.stars === 1 ? "star" : "stars" },
      ...(release ? [{ value: release.tag, label: releasedWords(release.at, now) }] : []),
    ],
    about: [
      {
        name: "Created",
        value: date(Math.floor(Date.parse(facts.createdAt) / 1000)),
        detail: "GitHub says so",
      },
      { name: "Branch", value: facts.defaultBranch, detail: "the one that is read" },
    ],
  };
}

function problemOf(lookup: Lookup, problem: BuildProblem): FirstReadProblem {
  const words = typeof problem.text === "string" ? problem.text : problem.title;
  return {
    kind: lookup.status === "private" ? "private" : problem.kind === "error" ? "failed" : "partial",
    words,
    action: problem.action,
  };
}

/** A repository's page before its first Report: what GitHub already says, the Build step by step or why there is none, and a kept place for each part. */
export function Building({
  lookup,
  progress,
  problem,
}: {
  lookup: Lookup;
  progress: BuildProgress | undefined;
  problem?: BuildProblem | null;
}) {
  const now = useNow();
  const state = lookup.build?.state;
  const busy = state === "queued" || state === "running" || (!problem && lookup.canBuild);
  return (
    <FirstRead
      name={lookup.name}
      description={lookup.facts?.description ?? null}
      {...factsOf(lookup.facts, now)}
      progress={progress}
      busy={busy}
      left={leftOf(progress)}
      problem={!busy && problem ? problemOf(lookup, problem) : null}
    />
  );
}
