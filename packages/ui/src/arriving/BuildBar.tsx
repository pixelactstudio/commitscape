import type { BuildProgress, BuildStepId, BuildStepNow } from "@commitscape/data";
import { cx } from "../ds/cx";
import { Step, type StepState } from "../ds/Step";
import { compact, grouped } from "../format";

const TITLES: Record<BuildStepId, string> = {
  history: "Read the history",
  code: "Count the code",
  lines: "Date every line",
  hotspots: "Find Hotspots",
  github: "Ask GitHub",
};

const ORDER: BuildStepId[] = ["history", "code", "lines", "hotspots", "github"];

const STATE: Record<BuildStepNow["state"], StepState> = {
  done: "done",
  running: "now",
  waiting: "next",
};

/** What a step found, or how far it is, in a few words. */
export function stepWords(step: BuildStepNow): string {
  const percent = step.percent;
  switch (step.id) {
    case "history":
      if (step.found?.commits !== undefined) return `${grouped(step.found.commits)} commits`;
      return step.state === "running" && percent !== null ? `about ${percent}%` : "";
    case "code":
      if (step.found?.codeLines !== undefined) return `${compact(step.found.codeLines)} lines`;
      return step.state === "running" && percent !== null ? `about ${percent}%` : "";
    case "lines":
      return step.state === "running" && percent !== null ? `${percent}% of the lines` : "";
    case "github":
      return step.state === "running" ? "For pull requests" : "";
    default:
      return "";
  }
}

function stepsOf(progress: BuildProgress | null | undefined): BuildStepNow[] {
  return (
    progress?.steps ??
    ORDER.map((id) => ({ id, state: "waiting", percent: null, found: null, seconds: null }))
  );
}

function waitWords(progress: BuildProgress | null | undefined, left: string | null): string {
  const after = "It goes on without you. Home says when it is done.";
  if (progress?.state === "queued" && progress.ahead > 0)
    return `${progress.ahead} ${progress.ahead === 1 ? "Build is" : "Builds are"} ahead of it. ${after}`;
  return left ? `${left} left. ${after}` : after;
}

/** A first Build step by step: along the page on a desktop, down it on a phone. */
export function BuildBar({
  progress,
  left = null,
  className,
}: {
  progress: BuildProgress | null | undefined;
  left?: string | null;
  className?: string;
}) {
  const steps = stepsOf(progress);
  const firstNext = steps.findIndex((s) => s.state === "waiting");
  return (
    <section
      aria-label="Building the Report"
      className={cx(
        "flex gap-8 border-b border-line-default bg-surface-sunken px-6 py-5 max-lg:flex-col max-lg:gap-3 max-sm:bg-transparent max-sm:px-4 max-sm:py-4",
        className,
      )}
    >
      <ol className="flex min-w-0 flex-1 gap-8 max-lg:hidden">
        {steps.map((s, i) => (
          <Step
            key={s.id}
            state={STATE[s.state]}
            title={TITLES[s.id]}
            when={stepWords(s) || "\u00a0"}
            last={i === steps.length - 1}
          />
        ))}
      </ol>
      <ol className="flex flex-col lg:hidden">
        {steps.map((s, i) => {
          const state = STATE[s.state];
          const last = i === steps.length - 1;
          const later = i === firstNext ? "Next" : last ? "Last" : "";
          return (
            <li
              key={s.id}
              aria-current={state === "now" ? "step" : undefined}
              className="flex gap-3"
            >
              <span aria-hidden className="flex w-3 shrink-0 flex-col items-center pt-1">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="shrink-0">
                  {state === "done" && <circle cx="6" cy="6" r="5" className="fill-primary" />}
                  {state === "now" && (
                    <circle
                      cx="6"
                      cy="6"
                      r="4.75"
                      strokeWidth="2.5"
                      className="stroke-primary"
                    />
                  )}
                  {state === "next" && (
                    <circle
                      cx="6"
                      cy="6"
                      r="5"
                      strokeDasharray="2 2"
                      className="stroke-line-control"
                    />
                  )}
                </svg>
                {!last && (
                  <span
                    className={cx("w-px flex-1", state === "done" ? "bg-primary" : "bg-line-strong")}
                  />
                )}
              </span>
              <span className={cx("flex flex-col", !last && "pb-3")}>
                <span
                  className={cx(
                    "type-body-16",
                    state === "next" ? "text-secondary" : "text-primary",
                  )}
                >
                  {s.id === "github" ? "Ask GitHub about pull requests" : TITLES[s.id]}
                  <span className="sr-only">
                    , {state === "done" ? "done" : state === "now" ? "now" : "not yet"}
                  </span>
                </span>
                <span className="type-body-14 text-tertiary">
                  {state === "next" ? later : stepWords(s)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex shrink-0 flex-col lg:w-59">
        <span className="type-body-14-medium text-primary max-lg:sr-only">You need not wait</span>
        <p className="type-small-13 text-secondary max-lg:type-body-14">
          <span className="lg:hidden">You need not wait. </span>
          {waitWords(progress, left)}
        </p>
      </div>
    </section>
  );
}
