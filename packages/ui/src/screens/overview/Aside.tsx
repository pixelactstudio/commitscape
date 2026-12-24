import { AlertTriangle, GitPullRequest, RefreshCw01, Users01 } from "@untitledui/icons";
import type { Outline } from "@commitscape/data";
import { Button, Fact, Finding, useReportClock, useWaitSign } from "../../ds";
import { useGitOptional } from "../../git/source";
import { useTo } from "../../entityLink";
import { GIT_SCREENS, type Screen } from "../../route";
import * as to from "../../to";
import { NOT_COUNTED } from "./Drawing";
import { FactsSkeleton, FindingsSkeleton } from "./Skeleton";
import { firstNames, grouped, longDate, short, type FindingFact } from "./words";

function targetOf(finding: FindingFact["to"], git: boolean): to.Target {
  if (finding.screen === "code")
    return git && finding.code ? to.folder(finding.code) : { screen: "risk" };
  if (finding.screen === "people") return { screen: "people", id: undefined };
  return { screen: finding.screen, tab: finding.tab };
}

export function LookAtFirst({
  findings,
  loading,
  failed,
  lastRead,
  onRetry,
  young,
}: {
  findings: readonly FindingFact[];
  loading: boolean;
  failed: boolean;
  lastRead?: string | undefined;
  onRetry?: () => void;
  young?: boolean;
}) {
  const { href } = useTo();
  const git = useGitOptional() !== null;
  const sign = useWaitSign(loading);
  const link = (finding: FindingFact) => {
    const target = targetOf(finding.to, git);
    if (!git && GIT_SCREENS.includes(target.screen as Screen)) return undefined;
    return href(target);
  };
  return (
    <section
      aria-labelledby="look-title"
      className="flex min-w-0 flex-1 flex-col pb-2 xl:flex-none"
    >
      <h2
        id="look-title"
        className="px-6 pt-6 pb-2 text-primary type-heading-16 max-sm:px-4 max-sm:pb-2.5 max-sm:type-heading-20"
      >
        Look at first
      </h2>
      {findings.length === 0 && !failed && !loading ? (
        <p className="px-6 pt-0 pb-4 text-pretty type-body-14 text-secondary max-sm:px-4">
          {young ? "Nothing yet. " : "Nothing needs a look. "}
          Code nobody looks after, packages without releases and reviews that wait{" "}
          {young ? "will show" : "would show"} here.
        </p>
      ) : (
        <ul
          data-list
          className="flex flex-col divide-y divide-line-subtle max-sm:*:py-1 max-sm:*:last:pb-0"
        >
          {findings.map((finding) => (
            <li key={finding.key}>
              <Finding
                level={finding.level}
                title={finding.title}
                reason={finding.reason}
                action={finding.action}
                href={link(finding)}
                icon={
                  finding.key === "idle"
                    ? GitPullRequest
                    : finding.key === "people"
                      ? Users01
                      : undefined
                }
                className="max-sm:pl-4"
              />
            </li>
          ))}
          {loading && sign && (
            <li>
              <FindingsSkeleton rows={1} />
            </li>
          )}
          {failed && (
            <li className="flex gap-3 py-4 pr-5 pl-6 max-sm:pr-4 max-sm:pl-4">
              <span className="flex h-5 shrink-0 items-center max-sm:size-7 max-sm:justify-center">
                <AlertTriangle size={16} className="text-secondary max-sm:size-5" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col items-start gap-1">
                <p className="type-body-14-medium text-primary">
                  Pull requests and reviews could not be read
                </p>
                <p className="type-small-13 text-secondary">
                  Everything else here comes from the history of the code, and it is complete.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3 empty:hidden">
                  {onRetry && (
                    <Button icon={RefreshCw01} onClick={onRetry}>
                      Try again
                    </Button>
                  )}
                  {lastRead && (
                    <span className="type-small-13 text-tertiary">Last read at {lastRead}</span>
                  )}
                </div>
              </div>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function releaseWords(releases: Outline["releases"]): string {
  const gap = releases.typical_gap_days ?? releases.typical_gap_days_all;
  if (gap !== null) return `Every ${grouped(gap)} days, by the median`;
  return `${grouped(releases.in_year)} in 12 months`;
}

export function About({
  outline,
  loading,
  you,
}: {
  outline: Outline | null;
  loading: boolean;
  you: number | null;
}) {
  const bus = outline?.bus_factor ?? null;
  const { offset } = useReportClock();
  const sole = outline?.people === 1 ? outline.most : null;
  const bots = sole ? Math.max(0, outline!.commits - sole.commits) : 0;
  return (
    <section
      aria-labelledby="about-title"
      className="flex min-w-0 flex-1 flex-col gap-3.5 p-6 max-sm:hidden xl:flex-none"
    >
      <h2 id="about-title" className="text-primary type-heading-16">
        About
      </h2>
      {loading ? (
        <FactsSkeleton />
      ) : !outline ? (
        <p className="type-body-14 text-secondary">{NOT_COUNTED}</p>
      ) : (
        <dl className="flex flex-col gap-3.5">
          <Fact
            name="Maintainers"
            value={grouped(outline.maintainers_total)}
            detail="3 commits or more in 90 days"
          />
          <Fact
            name="Bus Factor"
            value={bus === null ? "None" : grouped(bus)}
            detail={
              bus === null
                ? "No commit in the last year"
                : bus <= 3
                  ? `${firstNames(
                      outline.year_people.slice(0, bus).map((p) => p.person),
                      you,
                    )}, over the last year${
                      outline.bus_factor_before !== null && outline.bus_factor_before !== bus
                        ? `. It was ${grouped(outline.bus_factor_before)}.`
                        : ""
                    }`
                  : "People behind 80% of the last year's commits"
            }
          />
          <Fact
            name="Code"
            value={`${short(outline.code_lines)} ${outline.code_lines === 1 ? "line" : "lines"}`}
            detail={`${grouped(outline.files)} ${outline.files === 1 ? "file" : "files"} in ${grouped(outline.folders)} ${outline.folders === 1 ? "folder" : "folders"}`}
          />
          {outline.first_commit !== null && (
            <Fact
              name="First commit"
              value={longDate(outline.first_commit, offset)}
              detail={
                sole && bots > 0
                  ? `${grouped(sole.commits)} ${sole.commits === 1 ? "commit" : "commits"} by 1 author, ${grouped(bots)} by Bots`
                  : `${grouped(outline.commits)} ${outline.commits === 1 ? "commit" : "commits"} by ${grouped(outline.people)} ${outline.people === 1 ? "author" : "authors"}`
              }
            />
          )}
          <Fact
            name="Releases"
            value={outline.releases.events ? grouped(outline.releases.events) : "None yet"}
            detail={outline.releases.events ? releaseWords(outline.releases) : undefined}
          />
        </dl>
      )}
    </section>
  );
}
