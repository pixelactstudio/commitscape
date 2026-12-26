import { cx, Presence, useReportClock, type PresenceState } from "../../ds";
import type { Outline } from "@commitscape/data";
import { ago, percent, short } from "./words";

export type RepoInfo = {
  owner: string;
  name: string;
  about: string | null;
  license: string | null;
  stars: number | null;
  visibility: string | null;
  archived: boolean;
  yours: boolean;
};

const YEAR = 365 * 86_400;

export function standingOf(
  repo: Pick<RepoInfo, "archived">,
  outline: Pick<Outline, "maintainers_total" | "last_commit"> | null,
  anchor: number,
): { state: PresenceState; word: string } | null {
  if (repo.archived) return { state: "gone", word: "Archived" };
  if (!outline) return null;
  if (outline.maintainers_total > 0) return { state: "active", word: "Active" };
  if (outline.last_commit !== null && anchor - outline.last_commit <= YEAR)
    return { state: "quiet", word: "Quiet" };
  return { state: "gone", word: "No commits in a year" };
}

type Fact = { value: string; label: string };

function factsOf(
  repo: RepoInfo,
  outline: Outline | null,
  clock: { now: number; offset: number },
): Fact[] {
  const out: Fact[] = [];
  const language = outline?.language;
  if (language)
    out.push({
      value: language.name,
      label: language.share >= 0.995 ? "all of the code" : `${percent(language.share)} of the code`,
    });
  const hidden = repo.visibility === "Private";
  if (repo.license && repo.license !== "NOASSERTION")
    out.push({ value: repo.license, label: "licence" });
  if (repo.stars !== null) out.push({ value: short(repo.stars), label: "stars" });
  if (hidden)
    out.push({ value: "Private", label: repo.yours ? "only you can see it" : "with access only" });
  const last = outline?.releases.last;
  if (last)
    out.push({ value: last.name, label: `released ${ago(last.time, clock.now, clock.offset)}` });
  return out;
}

/** The repository itself: its name, whether it is kept, what it is, and four facts about it. */
export function Head({
  repo,
  outline,
  anchor,
}: {
  repo: RepoInfo;
  outline: Outline | null;
  anchor: number;
}) {
  const standing = standingOf(repo, outline, anchor);
  const facts = factsOf(repo, outline, useReportClock());
  const long = repo.name.length > 24;
  return (
    <section
      aria-labelledby="repository-name"
      className={cx(
        "flex flex-col gap-4 border-b border-line-default px-6 py-7 max-sm:gap-0 max-sm:px-4 max-sm:pt-5 max-sm:pb-4",
        !long && "xl:flex-row xl:items-end xl:gap-8",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-3.5 max-sm:justify-between">
          <h2
            id="repository-name"
            title={repo.name}
            className={cx(
              "min-w-0 text-primary",
              long ? "type-title-28 break-words" : "truncate type-title-36",
            )}
          >
            {repo.name}
          </h2>
          {standing && (
            <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-surface-selected px-2.25">
              <Presence state={standing.state} label={standing.word} className="text-primary" />
            </span>
          )}
        </div>
        <p
          className={cx(
            "max-w-180 text-pretty type-body-14",
            repo.about ? "text-secondary" : "text-tertiary",
          )}
        >
          {repo.about ?? "No description on GitHub yet."}
        </p>
      </div>
      {facts.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-3 max-sm:hidden">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col-reverse gap-0.5">
              <dt className="type-small-13 text-tertiary">{fact.label}</dt>
              <dd className="type-body-14-medium text-primary">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
