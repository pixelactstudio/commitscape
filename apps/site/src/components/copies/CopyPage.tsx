import { useMemo, type ReactNode } from "react";
import { useNavigate, useRouteContext, useRouterState } from "@tanstack/react-router";
import { Link01, SwitchHorizontal01 } from "@untitledui/icons";
import { cappedWords, NO_COPY, type CopiedReport, type Copy } from "@commitscape/data";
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
import {
  ComparisonNotKept,
  copyFoot,
  copyReason,
  CopyShell,
  copyTitle,
  ProfileCopy,
  VersusCopy,
} from "@commitscape/ui/copies";
import { ProofDoc } from "@commitscape/ui/person";
import {
  Button,
  DrawnAsOfContext,
  useNotify,
  useSiteParts,
  type FrameNav,
} from "@commitscape/ui/ds";
import { copyGit, copySource } from "#/lib/copies";
import { useHydrated } from "#/lib/hydrated";

const UTC = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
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

/** What a link that opens nothing says, the same whatever became of it. */
export function NoCopy() {
  return <LinkClosed title="This link opens nothing" words={NO_COPY} />;
}

/** A Copy as anybody with its link sees it, by its kind. */
export function CopyPage({ copy }: { copy: Copy }) {
  if (copy.kind === "report" && copy.reports[0])
    return <CopiedReportPage copy={copy} report={copy.reports[0]} />;
  return <SharedCopy copy={copy} />;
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

function SharedCopy({ copy }: { copy: Copy }) {
  const site = useSiteParts();
  const copyLink = useCopyThisLink();
  const reason = copyReason(copy);
  const title = copyTitle(copy);
  const nav: FrameNav = {
    ...site,
    groups: site.visitor ? [] : site.others,
    others: [],
    visitor: site.visitor && { ...site.visitor, ...(reason ? { reason } : {}) },
    place: copy.kind === "profile" || copy.kind === "org" ? title : copy.title,
    page: copy.kind === "profile" ? "Profile" : copy.kind === "org" ? "Overview" : title,
  };
  const person = copy.kind === "profile" || copy.kind === "versus";
  return (
    <CopyShell
      nav={nav}
      title={title}
      onCopyLink={copyLink}
      narrow={person}
      foot={person ? undefined : copyFoot(copy)}
    >
      <DrawnAsOfContext value={copy.at}>
        <Body copy={copy} onCopyLink={copyLink} />
      </DrawnAsOfContext>
    </CopyShell>
  );
}

function Body({ copy, onCopyLink }: { copy: Copy; onCopyLink: () => void }): ReactNode {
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
      return <ProfileCopy copy={copy} onCopyLink={onCopyLink} />;
    case "versus":
      return <VersusCopy copy={copy} />;
  }
}

function CopiedCompare({ copy }: { copy: Extract<Copy, { kind: "compare" }> }) {
  const { comparison } = copy;
  const sides = useMemo(() => (comparison ? sidesOf(comparison) : []), [comparison]);
  if (!comparison || sides.length < 2) return <ComparisonNotKept reports={copy.reports} />;
  return (
    <CompareView sides={sides} at={comparison.at} oldBefore={comparison.sides[0]!.oldBefore} />
  );
}

function CopiedOrg({ copy }: { copy: Extract<Copy, { kind: "org" }> }) {
  const notify = useNotify();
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
          () => notify({ text: "Question copied" }),
          () => notify({ kind: "failed", text: "Could not copy" }),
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
      <DrawnAsOfContext value={copy.at}>
        <App route={asked} go={go} slots={slots} logins={logins} {...(git ? { git } : {})} />
      </DrawnAsOfContext>
    </SourceContext>
  );
}
