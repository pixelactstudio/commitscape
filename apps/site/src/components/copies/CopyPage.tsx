import { useMemo, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  COPY_WORDS,
  NO_COPY,
  type CopiedReport,
  type Copy,
  type VersusRow,
} from "@commitscape/data";
import {
  App,
  CompareView,
  orgOfBundle,
  orgOfProjects,
  OrgView,
  queryOf,
  SCREEN_SKELETONS,
  ScreenColumn,
  screensOf,
  sidesOf,
  SourceContext,
  toRoute,
  toSearch,
  Workspace,
  type Route as Where,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { Sheet } from "@commitscape/ui/sheet";
import { Notice } from "#/components/Notice";
import { SharedHead } from "#/components/shared/SharedHead";
import { WorkDoc } from "#/components/you/WorkDoc";
import { copyGit, copySource } from "#/lib/copies";
import { useHydrated } from "#/lib/hydrated";
import { useToast } from "#/lib/toast";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** The day and minute a Copy was made, in words. */
export const madeOn = (at: number): string => `${WHEN.format(new Date(at * 1000))} UTC`;

const takenWords = (n: number) =>
  n === 0
    ? ""
    : ` ${n === 1 ? "One repository" : `${n} repositories`} in it ${n === 1 ? "is" : "are"} no longer public and left out.`;

/** What a link that opens nothing says, the same whatever became of it. */
export function NoCopy() {
  return <Notice eyebrow="A shared link" title="This link opens nothing" words={NO_COPY} />;
}

/** A Copy as anybody with its link sees it, by its kind. */
export function CopyPage({ copy }: { copy: Copy }) {
  if (copy.kind === "report" && copy.reports[0])
    return <CopiedReportPage copy={copy} report={copy.reports[0]} />;
  return (
    <Sheet>
      <SharedHead
        eyebrow={`A shared ${COPY_WORDS[copy.kind]}`}
        title={copy.title}
        words={`As it was on ${madeOn(copy.at)}. Nothing in it is brought up to date.${takenWords(copy.takenOut)}`}
      />
      <Body copy={copy} />
    </Sheet>
  );
}

function Body({ copy }: { copy: Copy }): ReactNode {
  switch (copy.kind) {
    case "report":
      return null;
    case "compare":
      return <CopiedCompare copy={copy} />;
    case "org":
      return <CopiedOrg copy={copy} />;
    case "work":
      return (
        <WorkDoc
          work={copy.work}
          name={copy.work.name ?? copy.work.login}
          eyebrow={`Proof of Work, kept on ${madeOn(copy.at)}`}
        />
      );
    case "profile":
      return <CopiedProfile copy={copy} />;
    case "versus":
      return <CopiedVersus copy={copy} />;
  }
}

function CopiedCompare({ copy }: { copy: Extract<Copy, { kind: "compare" }> }) {
  const { comparison } = copy;
  const sides = useMemo(() => (comparison ? sidesOf(comparison) : []), [comparison]);
  if (!comparison || sides.length < 2)
    return (
      <Part title="These numbers were not kept">
        <Facts
          rows={copy.reports.map((r) => [
            `${r.owner}/${r.name}`,
            <a key={r.name} href={`/gh/${r.owner}/${r.name}`} className="underline">
              Open its Report
            </a>,
          ])}
        />
      </Part>
    );
  return (
    <CompareView sides={sides} at={comparison.at} oldBefore={comparison.sides[0]!.oldBefore} />
  );
}

function CopiedOrg({ copy }: { copy: Extract<Copy, { kind: "org" }> }) {
  const toast = useToast();
  const data = useMemo(
    () => (copy.projects ? orgOfProjects(copy.projects) : orgOfBundle(copy.org)),
    [copy.projects, copy.org],
  );
  return (
    <OrgView
      data={data}
      use={copy.use}
      onCopy={(text) =>
        void navigator.clipboard?.writeText(text).then(
          () => toast("Question copied"),
          () => toast("Could not copy", "error"),
        )
      }
      foot={
        copy.more ? (
          <p>These are the 1,000 repositories that had been pushed to most recently.</p>
        ) : undefined
      }
    />
  );
}

function CopiedReportPage({ copy, report }: { copy: Copy; report: CopiedReport }) {
  const hydrated = useHydrated();
  const navigate = useNavigate();
  const search = useRouterState({ select: (s) => s.location.search });
  const asked = toRoute(search as Record<string, unknown>);
  const { id, path } = copy;
  const source = useMemo(() => copySource(id, report), [id, report]);
  const git = useMemo(() => copyGit({ id, path }, report), [id, path, report]);
  const logins = useMemo(() => new Map(report.logins), [report.logins]);
  const go = (change: Partial<Where>, replace = false) =>
    void navigate({
      to: ".",
      search: ((prev: Record<string, unknown>) => toSearch({ ...prev, ...change })) as never,
      replace,
      resetScroll: false,
    });
  const slots: WorkspaceSlots = {
    label: `${report.owner}/${report.name}`,
    owner: report.owner,
    name: report.name,
    visibility: "Copy",
    stars: report.facts?.stars ?? null,
    about: report.facts?.description ?? null,
    build: { state: "built", title: `Made ${madeOn(copy.at)}` },
    head: report.head,
    link: (r) => `${path}${queryOf(r)}`,
  };
  const Opening = SCREEN_SKELETONS[asked.screen];
  if (!hydrated)
    return (
      <Workspace slots={slots} route={asked} screens={screensOf(!!git)}>
        <div aria-busy="true" aria-label="Opening the Report">
          <ScreenColumn wide={asked.screen === "universe"}>
            <Opening />
          </ScreenColumn>
        </div>
      </Workspace>
    );
  return (
    <SourceContext value={source}>
      <App route={asked} go={go} slots={slots} logins={logins} {...(git ? { git } : {})} />
    </SourceContext>
  );
}

function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 t-body text-ink">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-2">{label}</dt>
          <dd className="m-0 tabular-nums">{value ?? "Not known"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 px-4 py-6 sm:px-sheet-pad">
      <h2 className="m-0 t-h2 text-ink">{title}</h2>
      {children}
    </section>
  );
}

const SPAN_WORDS = {
  "30d": "30 days",
  "90d": "90 days",
  "1y": "12 months",
  all: "All of it",
} as const;

function CopiedProfile({ copy }: { copy: Extract<Copy, { kind: "profile" }> }) {
  const { profile, engine, traits, windows } = copy;
  const t = profile.totals;
  return (
    <>
      <Part title="In all">
        <Facts
          rows={[
            ["Contributions", t.contributions],
            ["Commits", t.commits],
            ["Pull requests merged", t.prsMerged],
            ["Reviews", t.reviews],
            ["Longest streak, in days", t.longestStreak],
            ["Lines that still run", engine.surviving],
          ]}
        />
      </Part>
      <Part title="By Window">
        <Facts
          rows={windows.map((w) => [
            SPAN_WORDS[w.span],
            `${w.contributions} contributions on ${w.activeDays} days`,
          ])}
        />
      </Part>
      <Part title="Repositories">
        <Facts
          rows={profile.repositories.map((r) => [`${r.owner}/${r.name}`, `${r.commits} commits`])}
        />
      </Part>
      <Part title="Archetypes">
        <Facts rows={traits.archetypes.map((a) => [a.title, a.rule])} />
      </Part>
    </>
  );
}

function CopiedVersus({ copy }: { copy: Extract<Copy, { kind: "versus" }> }) {
  const { a, b, rows } = copy.versus;
  const value = (r: VersusRow, side: "a" | "b") => r[side] ?? "Not known";
  return (
    <Part title="Side by side">
      <table className="w-full max-w-2xl border-collapse text-left t-body text-ink">
        <thead>
          <tr>
            <th scope="col">What</th>
            <th scope="col">@{a.identity.login}</th>
            <th scope="col">@{b.identity.login}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.view}>
              <th scope="row" className="font-normal text-ink-2">
                {r.label}
              </th>
              <td className={r.winner === "a" ? "font-medium" : ""}>{value(r, "a")}</td>
              <td className={r.winner === "b" ? "font-medium" : ""}>{value(r, "b")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Part>
  );
}
