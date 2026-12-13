import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Check, CircleAlert, Lock, LoaderCircle, SearchX } from "lucide-react";
import type { BuildProgress, BuildStepId, BuildStepNow, Facts, Lookup } from "@commitscape/data";
import { compact, date, many } from "@commitscape/ui";
import {
  Badge,
  Col,
  Columns,
  Hero,
  Meter,
  RuleH,
  Section,
  SecHead,
  SectionState,
  Skel,
  SkelBars,
  SkelLedger,
  SkelRows,
  cx,
} from "@commitscape/ui/sheet";
import { leftWords } from "#/lib/build";
import { useHydrated } from "#/lib/hydrated";

const TITLE: Record<BuildStepId, string> = {
  history: "Read the history",
  code: "Count the code",
  lines: "Lines over time",
  hotspots: "Hotspots and coupling",
  github: "GitHub",
};

const DOING: Record<BuildStepId, string> = {
  history: "commits and people",
  code: "code lines at HEAD",
  lines: "and Surviving Lines",
  hotspots: "and the files that change together",
  github: "pull requests and releases",
};

const AFTER: Record<BuildStepId, string> = {
  history: "when its turn comes",
  code: "after the history is read",
  lines: "after the code is counted",
  hotspots: "after lines over time",
  github: "pull requests and releases",
};

function agoWords(seconds: number): string {
  if (seconds < 60) return "just now";
  const m = Math.floor(seconds / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

function took(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;
  const m = Math.floor(seconds / 60);
  return `${m} min ${Math.round(seconds % 60)}s`;
}

function useNow(on: boolean): number | null {
  const hydrated = useHydrated();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 5000);
    return () => clearInterval(t);
  }, [on]);
  return hydrated ? now : null;
}

function foundWords(step: BuildStepNow): string {
  const f = step.found;
  if (step.state === "waiting") return AFTER[step.id];
  if (step.state === "running")
    return step.percent !== null ? `${DOING[step.id]}, ${step.percent}%` : DOING[step.id];
  if (step.id === "history" && f?.commits !== undefined)
    return `${many(f.commits, "commit", "commits")}, ${many(f.people ?? 0, "person", "people")}`;
  if (step.id === "code" && f?.codeLines !== undefined)
    return `${compact(f.codeLines)} code lines at HEAD`;
  return DOING[step.id];
}

function StepMark({ step, n }: { step: BuildStepNow; n: number }) {
  if (step.state === "done")
    return (
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-presence-active text-white">
        <Check size={12} strokeWidth={3} aria-hidden />
      </span>
    );
  if (step.state === "running")
    return (
      <span className="grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-brand-600">
        <span className="size-2 rounded-full bg-brand-600" />
      </span>
    );
  return (
    <span className="grid size-5 shrink-0 place-items-center rounded-full border border-rule-strong text-[11px] leading-[14px] text-ink-3 tabular-nums">
      {n}
    </span>
  );
}

function Step({ step, n, progress }: { step: BuildStepNow; n: number; progress: BuildProgress }) {
  const waiting = step.state === "waiting";
  const late = progress.expected !== null && progress.elapsed >= progress.expected;
  const time =
    step.state === "running" && step.id !== "github"
      ? progress.left !== null
        ? `${leftWords(progress.left)} left`
        : late
          ? "taking longer than most"
          : null
      : step.state === "done" && step.seconds !== null
        ? took(step.seconds)
        : null;
  return (
    <li
      className="flex min-w-0 flex-col gap-2"
      aria-current={step.state === "running" ? "step" : undefined}
    >
      <span className="flex items-center gap-2">
        <StepMark step={step} n={n} />
        <span className={cx("t-small-m", waiting ? "text-ink-3" : "text-ink")}>
          {TITLE[step.id]}
          <span className="sr-only">
            {step.state === "done"
              ? ", done"
              : step.state === "running"
                ? ", under way"
                : ", waiting"}
          </span>
        </span>
      </span>
      <span className="flex flex-col gap-0.5 ps-7 t-small">
        <span className={waiting ? "text-ink-3" : "text-ink-2"}>{foundWords(step)}</span>
        {time && (
          <span className={step.state === "running" ? "text-brand-600" : "text-ink-3"}>{time}</span>
        )}
      </span>
    </li>
  );
}

const STEP_GRID =
  "m-0 grid list-none grid-cols-1 gap-x-6 gap-y-4 p-0 sm:grid-cols-3 lg:grid-cols-5";

function StepsSkeleton() {
  return (
    <ol aria-hidden className={STEP_GRID}>
      {[0, 1, 2, 3, 4].map((i) => (
        <li key={i} className="flex flex-col gap-2">
          <span className="flex items-center gap-2">
            <Skel w={20} h={20} round />
            <Skel w={110} />
          </span>
          <span className="ps-7">
            <Skel w={140} />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A Build in progress as a screen's first section: what it is doing in a line, how far along it is, and each step with what it found and how long is left. */
export function BuildSteps({ progress }: { progress: BuildProgress | undefined }) {
  const now = useNow(progress?.state === "running" || progress?.state === "queued");
  const queued = progress?.state === "queued";
  const started = progress?.startedAt ?? null;
  const line = !progress
    ? " "
    : queued
      ? `${progress.ahead > 0 ? `${many(progress.ahead, "Build is", "Builds are")} ahead of it; it starts as soon as ${progress.ahead === 1 ? "it ends" : "they end"}.` : "It starts in a moment."} You can leave this page.`
      : `Started ${started !== null && now !== null ? agoWords(Math.max(0, now - started)) : "a moment ago"}. Sections fill in as each step finishes; you can leave this page.`;
  return (
    <section aria-labelledby="build-steps" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="build-steps" className="m-0 t-h2 text-ink">
          {queued ? "Waiting for its turn" : "Building the Report"}
        </h2>
        <span className="order-last w-full min-w-0 t-small text-ink-3 sm:order-none sm:w-auto sm:flex-1">
          {line}
        </span>
        {progress && !queued && (
          <span className="ms-auto t-figure-m text-brand-600 tabular-nums">
            {progress.percent}%
          </span>
        )}
      </div>
      <Meter value={progress?.percent ?? 0} max={100} label="How far the Build is" />
      {progress ? (
        <ol className={STEP_GRID} aria-label="Steps">
          {progress.steps.map((s, i) => (
            <Step key={s.id} step={s} n={i + 1} progress={progress} />
          ))}
        </ol>
      ) : (
        <StepsSkeleton />
      )}
    </section>
  );
}

function Counting({
  progress,
  step,
  after,
}: {
  progress: BuildProgress | undefined;
  step: BuildStepId;
  after?: string;
}) {
  const now = progress?.steps.find((s) => s.id === step);
  const words =
    now?.state === "running" && now.percent !== null
      ? `Counting, ${now.percent}%`
      : `Counting, ${after ?? AFTER[step]}`;
  return (
    <span className="inline-flex items-center gap-1.5 t-small text-brand-600">
      <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />
      {words}
    </span>
  );
}

type ReadingSpec = {
  key: string;
  label: string;
  value: ReactNode;
  sub: ReactNode;
  waiting?: boolean;
};

function Readings({ facts }: { facts: Facts | null }) {
  const release = facts?.releases[0];
  const waiting = (key: string, label: string, sub: string): ReadingSpec => ({
    key,
    label,
    value: <Skel w={96} h={20} className="my-0.5" />,
    sub,
    waiting: true,
  });
  const items: ReadingSpec[] = [
    waiting("first", "First commit", AFTER.code),
    waiting("mainline", "On the Mainline", AFTER.code),
    waiting("head", "At HEAD", AFTER.lines),
    !facts
      ? waiting("release", "Latest release", "waiting for GitHub")
      : release
        ? {
            key: "release",
            label: "Latest release",
            value: release.name || release.tag,
            sub: release.at ? date(Date.parse(release.at) / 1000) : "on GitHub",
          }
        : {
            key: "release",
            label: "Latest release",
            value: "None yet",
            sub: "no releases on GitHub",
          },
    waiting("bus", "Bus Factor", AFTER.code),
  ];
  return (
    <dl
      aria-label="The repository in five facts"
      className="m-0 grid w-full grid-cols-2 gap-x-6 gap-y-5 md:flex md:gap-6"
    >
      {items.map((r, i) => (
        <Fragment key={r.key}>
          {i > 0 && (
            <span aria-hidden className="hidden w-px shrink-0 self-stretch bg-rule md:block" />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <dt className="t-small text-ink-3">{r.label}</dt>
            <dd className="m-0 flex min-w-0 items-center">
              {r.waiting ? (
                r.value
              ) : (
                <span className="truncate t-figure-m text-ink">{r.value}</span>
              )}
            </dd>
            <dd className={cx("m-0 truncate t-small", r.waiting ? "text-ink-3" : "text-ink-2")}>
              {r.sub}
            </dd>
          </div>
        </Fragment>
      ))}
    </dl>
  );
}

function Header({ lookup }: { lookup: Lookup }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="m-0 flex min-w-0 items-baseline gap-1.5 t-display">
          <span className="truncate text-ink-3">{lookup.owner}</span>
          <span className="text-ink-4">/</span>
          <span className="truncate text-ink">{lookup.name}</span>
        </h1>
        {lookup.status !== "not_found" && (
          <span className="flex items-center gap-1.5 pt-1">
            <Badge outline>{lookup.access === "public" ? "Public" : "Private"}</Badge>
          </span>
        )}
      </div>
      {lookup.facts?.description && (
        <p className="m-0 max-w-[720px] t-body text-ink-2 text-pretty">
          {lookup.facts.description}
        </p>
      )}
    </div>
  );
}

function ShareRowsSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center justify-between">
          <Skel w={120} />
          <Skel w={40} />
        </span>
      ))}
    </div>
  );
}

/** A repository's page before its first Report: its name, the Build step by step (or why there is none), what GitHub already says, and the Overview's sections as skeletons that fill in as their step finishes. */
export function Building({
  lookup,
  progress,
  problem,
}: {
  lookup: Lookup;
  progress: BuildProgress | undefined;
  problem?: {
    kind: "error" | "empty";
    title: string;
    text?: ReactNode;
    action?: { label: string; onClick?: () => void; href?: string };
  } | null;
}) {
  const busy =
    !!lookup.build && (lookup.build.state === "queued" || lookup.build.state === "running");
  const icon =
    lookup.status === "private" ? Lock : lookup.status === "not_found" ? SearchX : CircleAlert;
  return (
    <div className="flex w-full flex-col">
      <section
        aria-label="The repository"
        className="flex flex-col gap-6 px-4 py-7 sm:px-sheet-pad"
      >
        <Header lookup={lookup} />
        {busy && <BuildSteps progress={progress} />}
        {!busy && problem && (
          <SectionState
            kind={problem.kind}
            icon={icon}
            title={problem.title}
            text={problem.text}
            action={problem.action}
            minHeight={120}
          />
        )}
        <RuleH />
        <Readings facts={lookup.facts} />
      </section>
      <RuleH />
      <Hero
        ledger={<SkelLedger rows={5} />}
        head={<SecHead title="History" sub="Commits a month since the first commit." />}
        chart={<SkelBars n={30} h={176} />}
        foot={<Counting progress={progress} step="history" />}
      />
      <Section>
        <Columns>
          <Col w={640}>
            <SecHead title="Who writes it" sub="The people who made the Window's commits." />
            <SkelRows n={6} />
            <Counting progress={progress} step="history" />
          </Col>
          <Col className="gap-6">
            <div className="flex flex-col gap-4">
              <SecHead title="Languages" sub="Code lines at HEAD." />
              <Skel h={10} />
              <ShareRowsSkeleton />
              <Counting progress={progress} step="code" />
            </div>
            <RuleH />
            <div className="flex flex-col gap-3">
              <SecHead title="Surviving Lines" sub="Whose lines still run at HEAD." />
              <Skel h={10} />
              <ShareRowsSkeleton />
              <Counting progress={progress} step="lines" />
            </div>
          </Col>
        </Columns>
      </Section>
      <Section last>
        <Columns>
          <Col w={640}>
            <SecHead title="Quarter by quarter" sub="What each quarter added, and who was there." />
            <SkelRows n={6} avatar={false} />
            <Counting progress={progress} step="history" />
          </Col>
          <Col>
            <SecHead
              title="Code age"
              sub="Code lines at HEAD by the quarter their file first appeared."
            />
            <SkelBars n={14} h={120} />
            <Counting progress={progress} step="hotspots" />
          </Col>
        </Columns>
      </Section>
    </div>
  );
}
