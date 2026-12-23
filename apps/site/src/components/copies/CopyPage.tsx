import { useMemo, type ReactNode } from "react";
import { useNavigate, useRouteContext, useRouterState } from "@tanstack/react-router";
import { Globe01, Link01, SwitchHorizontal01 } from "@untitledui/icons";
import {
  cappedWords,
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
import { LinkClosed } from "@commitscape/ui/arriving";
import { ProofDoc } from "@commitscape/ui/person";
import { Sheet } from "@commitscape/ui/sheet";
import { Button, Frame, PageBar, useNotify, useSiteParts, type FrameNav } from "@commitscape/ui/ds";
import { copyGit, copySource } from "#/lib/copies";
import { useHydrated } from "#/lib/hydrated";
import { useToast } from "#/lib/toast";

const UTC = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** The day and minute a Copy was made, in words. */
export const madeOn = (at: number): string => `${UTC.format(new Date(at * 1000))} UTC`;

/** When a Copy was made, in the reader's own time once the browser can say it. */
function useMadeWords(at: number): string {
  const hydrated = useHydrated();
  if (!hydrated) return `Made ${madeOn(at)}`;
  const then = new Date(at * 1000);
  const time = then.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return then.toDateString() === new Date().toDateString()
    ? `Made today, ${time}`
    : `Made ${then.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}, ${time}`;
}

const takenWords = (n: number) =>
  n === 0
    ? ""
    : ` ${n === 1 ? "One repository" : `${n} repositories`} in it ${n === 1 ? "is" : "are"} no longer public and left out.`;

/** What a link that opens nothing says, the same whatever became of it. */
export function NoCopy() {
  return <LinkClosed title="This link opens nothing" words={NO_COPY} />;
}

/** A Copy as anybody with its link sees it, by its kind. */
export function CopyPage({ copy }: { copy: Copy }) {
  if (copy.kind === "report" && copy.reports[0])
    return <CopiedReportPage copy={copy} report={copy.reports[0]} />;
  return (
    <CopyFrame copy={copy}>
      <Sheet>
        <Body copy={copy} />
      </Sheet>
    </CopyFrame>
  );
}

function useCopyThisLink(): () => void {
  const notify = useNotify();
  return () =>
    void Promise.resolve(
      navigator.clipboard?.writeText(window.location.href) ?? Promise.reject(new Error()),
    ).then(
      () => notify({ text: "Link copied" }),
      () => notify({ kind: "failed", text: "Could not copy here. Copy it from the address bar." }),
    );
}

function reasonOf(copy: Copy): string | undefined {
  switch (copy.kind) {
    case "profile": {
      const first = (copy.profile.identity.name ?? copy.profile.identity.login).split(" ")[0];
      return `Put your own year beside ${first}’s, and see where you both work.`;
    }
    case "versus":
      return "Put your own year beside one of theirs.";
    case "org":
      return `See yourself in ${copy.title}: your commits in blue, and what waits for you.`;
    default:
      return undefined;
  }
}

function CopyFrame({ copy, children }: { copy: Copy; children: ReactNode }) {
  const site = useSiteParts();
  const copyLink = useCopyThisLink();
  const reason = reasonOf(copy);
  const nav: FrameNav = {
    ...site,
    groups: site.visitor ? [] : site.others,
    others: [],
    visitor: site.visitor && { ...site.visitor, ...(reason ? { reason } : {}) },
    place: copy.title,
    page: COPY_WORDS[copy.kind],
  };
  return (
    <Frame nav={nav}>
      <PageBar
        title={copy.title}
        actions={
          <Button icon={Link01} onClick={copyLink}>
            Copy link
          </Button>
        }
      />
      <div className="flex w-full max-w-sheet flex-col">
        {children}
        <p className="flex items-center justify-center gap-2 px-6 py-5 type-body-14 text-tertiary">
          <Globe01 size={16} aria-hidden className="shrink-0" />
          <span>
            Public work only, as it was on {DAY.format(new Date(copy.at * 1000))}.
            {takenWords(copy.takenOut)}
          </span>
        </p>
      </div>
    </Frame>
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
        <ProofDoc
          login={copy.work.login}
          name={copy.work.name ?? copy.work.login}
          from={copy.work.from}
          to={copy.work.to}
          at={copy.work.at}
          items={copy.work.items}
          more={copy.more}
          reviews={copy.work.noReviews !== true}
          capped={cappedWords(copy.work.capped)}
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
  const copyLink = useCopyThisLink();
  const { user } = useRouteContext({ from: "__root__" });
  const made = useMadeWords(copy.at);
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
    license: report.facts?.license ?? null,
    archived: report.facts?.archived ?? false,
    about: report.facts?.description ?? null,
    viewer: user?.login ?? null,
    head: report.head,
    build: { state: "built", title: made },
    actions: (
      <>
        <Button
          icon={SwitchHorizontal01}
          href={`/compare?repos=${encodeURIComponent(`${report.owner}/${report.name}`)}`}
        >
          Compare
        </Button>
        <Button icon={Link01} onClick={copyLink}>
          Copy link
        </Button>
      </>
    ),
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
