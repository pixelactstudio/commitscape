import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  GitBranch as BranchIcon,
  GitBranchPlus,
  GitPullRequest,
  TriangleAlert,
} from "lucide-react";
import {
  branchStateOf,
  TOP_MAX,
  type BranchState,
  type GitBranch,
  type GitBranches,
  type GitConflictsAcross,
  type People,
  type Presence as PresenceKind,
} from "@commitscape/data";
import { useLazyData } from "../data";
import { gitKey, useGit } from "../git/source";
import { date, grouped, many } from "../format";
import type { Go } from "../route";
import { EntityLink, PersonLink } from "../kit/link";
import { Avatar, Badge, Fact, FileCell, Legend, Presence } from "../sheet/atoms";
import * as to from "../to";
import { MoreLink, Segmented } from "../sheet/controls";
import { Col, Columns, Hero, Ledger, RuleH, Rows, SecHead, Section } from "../sheet/layout";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { BRANCH, fill, ink } from "../sheet/tones";
import type { ScreenProps } from "./props";

const DAY = 86_400;
const GANTT = 10;
const LISTED = 8;
const CONFLICTS = 5;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WORD: Record<BranchState, string> = {
  flight: "In flight",
  waiting: "Waiting",
  abandoned: "Abandoned",
  merged: "Merged",
};

type Row = { b: GitBranch; position: number; state: BranchState };

const shortDay = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** A repository's branches: the ones in flight and waiting on a timeline, every open branch sorted by the files it would collide on, those files once each across branches, and the abandoned ones by their author's Presence. */
export function BranchesScreen({ go }: ScreenProps) {
  const git = useGit();
  const loaded = useQuery({
    queryKey: gitKey(git, "branches"),
    queryFn: () => git.branches(),
    staleTime: Infinity,
    retry: 1,
  });
  if (loaded.isError)
    return (
      <Section last>
        <SectionState
          kind="error"
          title="The branches could not be read"
          text={loaded.error instanceof Error ? loaded.error.message : undefined}
          action={{ label: "Try again", onClick: () => void loaded.refetch() }}
          minHeight={320}
        />
      </Section>
    );
  if (!loaded.data) return <BranchesSkeleton />;
  return <Loaded data={loaded.data} go={go} />;
}

function Loaded({ data, go }: { data: GitBranches; go: Go }) {
  const git = useGit();
  const anchor = data.builtAt;
  const rows: Row[] = useMemo(
    () =>
      data.branches
        .map((b, position) => ({ b, position, state: branchStateOf(b, anchor) }))
        .filter((r) => r.b.name !== data.default),
    [data, anchor],
  );
  const conflicts = useQuery({
    queryKey: gitKey(git, "branch-conflicts"),
    queryFn: () => git.branchConflicts?.() ?? Promise.resolve(null),
    staleTime: Infinity,
    retry: 1,
    enabled: !!git.branchConflicts,
  });
  const open = rows.filter((r) => r.state !== "merged" && !r.b.bot);
  const bots = rows.filter((r) => r.state !== "merged" && r.b.bot).length;
  const merged = rows.filter((r) => r.state === "merged").length;
  const count = (s: BranchState) => open.filter((r) => r.state === s).length;
  const across = conflicts.data ?? null;
  const per = new Map((across?.branches ?? []).map((b) => [b.position, b]));
  const colliding = (across?.branches ?? []).filter((b) => b.conflicts > 0).length;
  const oldest = [...open].sort((a, b) => (a.b.baseAt || a.b.at) - (b.b.baseAt || b.b.at))[0];
  const none = open.length === 0;
  const [scale, setScale] = useState<"weeks" | "months">("weeks");
  const moving = open.filter((r) => r.state !== "abandoned");
  const lastMerged = rows.filter((r) => r.state === "merged").sort((a, b) => b.b.at - a.b.at)[0];
  const name = git.github.split("/").at(-1) ?? "This repository";
  return (
    <div className="flex w-full flex-col">
      <Hero
        ledger={
          <Ledger
            label="Open branches"
            figure={
              <>
                {grouped(open.length)}
                {none && (
                  <span className="ms-2 t-body tracking-normal text-ink-3">
                    besides {data.default}
                  </span>
                )}
              </>
            }
            rows={[
              {
                label: "In flight",
                value: grouped(count("flight")),
                aux: "a commit in 30 days",
                explain: "An open pull request, or a commit within 30 days of the last Build.",
              },
              { label: "Waiting", value: grouped(count("waiting")) },
              { label: "Abandoned", value: grouped(count("abandoned")), aux: "90 days quiet" },
              ...(none
                ? [
                    { label: "Merged", value: grouped(merged), aux: "not deleted" },
                    { label: "Default branch", value: data.default },
                  ]
                : [
                    {
                      label: "With a pull request",
                      value: grouped(open.filter((r) => r.b.pull?.state === "OPEN").length),
                    },
                    {
                      label: "Likely conflicts",
                      value: across ? grouped(colliding) : "–",
                      aux: "branches",
                    },
                    {
                      label: "Oldest open",
                      value: oldest ? age(anchor - (oldest.b.baseAt || oldest.b.at)) : "–",
                      aux: oldest ? monthYear(oldest.b.baseAt || oldest.b.at) : undefined,
                    },
                    { label: "Merged", value: grouped(merged), aux: "not deleted" },
                  ]),
            ]}
          />
        }
        head={<GanttHead none={none} scale={scale} onScale={setScale} />}
        chart={
          none ? (
            <SectionState
              icon={BranchIcon}
              title={`Only ${data.default}`}
              text={`${name} has one branch. Commits go straight to ${data.default}; a branch shows here from its fork to its last commit.`}
              minHeight={198}
            />
          ) : moving.length === 0 ? (
            <SectionState
              kind="clear"
              title="Nothing in flight or waiting"
              text={`Every open branch has been quiet for 90 days or more.`}
              minHeight={198}
            />
          ) : (
            <Gantt rows={moving} anchor={anchor} scale={scale} />
          )
        }
        foot={
          none ? (
            lastMerged ? (
              <Fact
                label="Last branch merged"
                value={lastMerged.b.name}
                aux={date(lastMerged.b.at)}
              />
            ) : undefined
          ) : (
            <Legend
              items={[
                { label: "In flight", tone: BRANCH.flight },
                { label: "Waiting", tone: BRANCH.waiting },
              ]}
            />
          )
        }
        footRight={
          !none && moving.length > GANTT ? (
            <MoreLink
              onClick={() =>
                document.getElementById("open-branches")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {grouped(open.filter((r) => r.state !== "abandoned").length - GANTT)} more in flight
              or waiting
            </MoreLink>
          ) : undefined
        }
      />
      <Section label="Open branches" id="open-branches">
        <Col>
          <BranchTable rows={open} per={per} anchor={anchor} bots={bots} go={go} none={none} />
        </Col>
      </Section>
      <Section label="Conflicts and abandoned" last>
        <Columns>
          <Col w={640}>
            <Conflicts
              across={across}
              loading={conflicts.isLoading}
              failed={conflicts.isError}
              none={none}
            />
          </Col>
          <Col>
            <Abandoned rows={open.filter((r) => r.state === "abandoned")} anchor={anchor} />
          </Col>
        </Columns>
      </Section>
    </div>
  );
}

function age(seconds: number): string {
  const days = seconds / DAY;
  if (days < 45) return many(Math.round(days), "day", "days");
  if (days < 365) return `${Math.round(days / 30)} months`;
  const y = Math.floor(days / 365);
  return many(y, "year", "years");
}

const monthYear = (t: number) => {
  const d = new Date(t * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

function GanttHead({
  none,
  scale,
  onScale,
}: {
  none: boolean;
  scale: "weeks" | "months";
  onScale: (s: "weeks" | "months") => void;
}) {
  return (
    <SecHead
      title="In flight and waiting"
      sub={
        none
          ? "Each branch from its fork to its last commit."
          : `The ${GANTT} most recent, each from its fork to its last commit. The dots are the wait since.`
      }
      right={
        none ? undefined : (
          <Segmented
            label="Scale"
            value={scale}
            options={[
              { value: "weeks", label: "Weeks" },
              { value: "months", label: "Months" },
            ]}
            onChange={onScale}
          />
        )
      }
    />
  );
}

function Gantt({
  rows,
  anchor,
  scale,
}: {
  rows: readonly Row[];
  anchor: number;
  scale: "weeks" | "months";
}) {
  const shown = [...rows].sort((a, b) => b.b.at - a.b.at).slice(0, GANTT);
  const earliest = Math.min(...shown.map((r) => r.b.baseAt || r.b.at));
  const span =
    scale === "weeks"
      ? Math.max(10 * 7 * DAY, Math.min(anchor - earliest + 7 * DAY, 26 * 7 * DAY))
      : 365 * DAY;
  const from = anchor - span;
  const at = (t: number) => Math.max(0, Math.min(1, (t - from) / (anchor - from)));
  const ticks: { t: number; label: string; major: boolean }[] = [];
  if (scale === "weeks") {
    const monday =
      Math.floor(from / DAY) * DAY + ((7 - ((Math.floor(from / DAY) + 3) % 7)) % 7) * DAY;
    for (let t = monday; t <= anchor; t += 7 * DAY)
      ticks.push({ t, label: String(new Date(t * 1000).getUTCDate()), major: false });
  }
  const months: { t: number; label: string }[] = [];
  const s = new Date(from * 1000);
  for (
    let d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 1));
    d.getTime() / 1000 <= anchor;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  ) {
    const m = d.getUTCMonth();
    months.push({
      t: d.getTime() / 1000,
      label:
        m === 0 || months.length === 0 ? `${MONTHS[m]} ${d.getUTCFullYear()}` : (MONTHS[m] ?? ""),
    });
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex w-full">
        <div className="flex w-[216px] shrink-0 flex-col pt-[44px]">
          {shown.map((r) => (
            <div key={r.b.name} className="flex h-6 min-w-0 items-center gap-2">
              <Avatar login={r.b.login} name={r.b.author} size={16} />
              <span className="truncate t-small text-ink" title={r.b.name}>
                {r.b.name}
              </span>
            </div>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: 44 + shown.length * 24 + 4 }}>
          <div className="absolute inset-x-0 top-[22px] h-px bg-rule" />
          {months.map((m) => (
            <span
              key={m.t}
              className="absolute top-0 flex h-[22px] items-start"
              style={{ left: `${at(m.t) * 100}%` }}
            >
              <span className="h-[18px] w-px bg-(--chart-axis)" />
              <span className="ms-1 t-micro font-medium whitespace-nowrap text-ink-2">
                {m.label}
              </span>
            </span>
          ))}
          {ticks.map((k) => (
            <span
              key={k.t}
              className="absolute top-[26px] bottom-1"
              style={{ left: `${at(k.t) * 100}%` }}
            >
              <span className="absolute inset-y-0 w-px bg-(--chart-grid)" />
              <span className="absolute top-0 ms-[3px] t-tick text-(--chart-tick)">{k.label}</span>
            </span>
          ))}
          <span className="absolute top-[26px] bottom-1 w-px bg-data" style={{ left: "100%" }} />
          <span
            className="absolute top-[25px] -translate-x-1/2 rounded-full bg-data px-1.5 text-[10.5px] leading-[17px] font-semibold text-(--color-text-on-accent)"
            style={{ left: "100%" }}
          >
            Today
          </span>
          {shown.map((r, i) => {
            const start = at(r.b.baseAt || r.b.at);
            const end = at(r.b.at);
            const tone = BRANCH[r.state] ?? "slate";
            const wait = anchor - r.b.at > 2 * DAY;
            const pr = r.b.pull?.state === "OPEN" ? r.b.pull.number : null;
            return (
              <div
                key={r.b.name}
                className="absolute inset-x-0"
                style={{ top: 44 + i * 24 + 5, height: 14 }}
              >
                <span
                  className="absolute h-[14px] rounded-[3px]"
                  title={`${r.b.name}: forked ${date(r.b.baseAt || r.b.at)}, last commit ${date(r.b.at)}`}
                  style={{
                    left: `${start * 100}%`,
                    width: `max(4px, ${(end - start) * 100}%)`,
                    background: fill(tone),
                  }}
                />
                {wait && (
                  <span
                    className="absolute top-[6px] h-0.5"
                    style={{
                      left: `calc(${end * 100}% + 4px)`,
                      right: 3,
                      backgroundImage: `radial-gradient(circle, ${fill(tone)} 1px, transparent 1.2px)`,
                      backgroundSize: "5px 2px",
                      opacity: 0.6,
                    }}
                  />
                )}
                {pr !== null && (
                  <span
                    className="absolute -top-px t-tick whitespace-nowrap text-ink-2"
                    style={{ right: `calc(${(1 - start) * 100}% + 6px)` }}
                  >
                    #{pr}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AheadBehind({ ahead, behind }: { ahead: number; behind: number }) {
  const scale = (v: number) => Math.min(62, (Math.log10(v + 1) / 3) * 62);
  return (
    <span
      className="flex w-[200px] items-center justify-end gap-1.5"
      title={`${grouped(behind)} behind the default branch, ${grouped(ahead)} ahead`}
    >
      <span className="w-8 text-end t-small text-ink-3 tabular-nums">{grouped(behind)}</span>
      <svg width={132} height={10} aria-hidden className="shrink-0">
        <line x1={66} x2={66} y1={0} y2={10} stroke="var(--chart-axis)" />
        <rect
          x={66 - scale(behind) - 1}
          y={2}
          width={scale(behind)}
          height={6}
          rx={3}
          fill="var(--cat-mist)"
        />
        <rect x={67} y={2} width={scale(ahead)} height={6} rx={3} fill="var(--data)" />
      </svg>
      <span className="w-7 t-small-m text-ink tabular-nums">{grouped(ahead)}</span>
    </span>
  );
}

function BranchTable({
  rows,
  per,
  anchor,
  bots,
  go,
  none,
}: {
  rows: readonly Row[];
  per: Map<number, GitConflictsAcross["branches"][number]>;
  anchor: number;
  bots: number;
  go: Go;
  none: boolean;
}) {
  const git = useGit();
  const [state, setState] = useState<"all" | BranchState>("all");
  const [all, setAll] = useState(false);
  const count = (s: BranchState) => rows.filter((r) => r.state === s).length;
  const chosen = rows.filter((r) => state === "all" || r.state === state);
  const sorted = [...chosen].sort(
    (a, b) =>
      (per.get(b.position)?.conflicts ?? 0) - (per.get(a.position)?.conflicts ?? 0) ||
      a.b.behind - b.b.behind ||
      b.b.at - a.b.at,
  );
  const shown = all ? sorted : sorted.slice(0, LISTED);
  return (
    <>
      <SecHead
        title="Open branches"
        sub="Sorted by the files they would collide on."
        right={
          none ? undefined : (
            <Segmented
              label="State"
              value={state}
              options={[
                { value: "all", label: "All", count: grouped(rows.length) },
                { value: "flight", label: "In flight", count: grouped(count("flight")) },
                { value: "waiting", label: "Waiting", count: grouped(count("waiting")) },
                { value: "abandoned", label: "Abandoned", count: grouped(count("abandoned")) },
              ]}
              onChange={(v) => setState(v)}
            />
          )
        }
      />
      {none ? (
        <SectionState
          icon={GitBranchPlus}
          title="No branches besides the default one"
          text="Push a branch and it shows here with how far it is behind and what it would collide on."
          minHeight={200}
        />
      ) : shown.length === 0 ? (
        <SectionState
          kind="clear"
          title={`No branch is ${WORD[state as BranchState]?.toLowerCase() ?? "open"}`}
          minHeight={160}
        />
      ) : (
        <div className="flex w-full flex-col overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
              <span className="flex-1">Branch</span>
              <span className="w-[84px]">State</span>
              <span className="w-[200px] text-end">Behind main, ahead</span>
              <span className="w-24">Pull request</span>
              <span className="w-10 text-end">Files</span>
              <span className="w-[72px]">Holders</span>
              <span className="w-[84px] text-end">Conflicts</span>
            </div>
            <Rows className="border-t border-rule">
              {shown.map((r) => {
                const p = per.get(r.position);
                const pr = r.b.pull && r.b.pull.state === "OPEN" ? r.b.pull : null;
                return (
                  <div key={r.b.name} className="flex min-h-[52px] items-center gap-4 px-2">
                    <span className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Avatar login={r.b.login} name={r.b.author} size={24} />
                      <span className="flex min-w-0 flex-col">
                        <a
                          href={`${git.github}/tree/${encodeURIComponent(r.b.name)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate t-body-m text-ink no-underline hover:underline"
                        >
                          {r.b.name}
                        </a>
                        <span className="truncate t-small text-ink-3">
                          <PersonLink login={r.b.login}>{r.b.author}</PersonLink>,{" "}
                          {r.b.baseAt > 0 ? `forked ${shortDay(r.b.baseAt)}, ` : ""}
                          <EntityLink to={to.commit(r.b.sha)} title={r.b.subject}>
                            last commit {shortDay(r.b.at)}
                          </EntityLink>
                        </span>
                      </span>
                    </span>
                    <span className="w-[84px]">
                      <Badge tone={BRANCH[r.state]}>{WORD[r.state]}</Badge>
                    </span>
                    <AheadBehind ahead={r.b.ahead} behind={r.b.behind} />
                    <span className="w-24">
                      {pr ? (
                        <button
                          type="button"
                          onClick={() => go({ screen: "pulls", pr: pr.number })}
                          className="plain-button inline-flex items-center gap-1.5 t-body text-ink hover:underline"
                        >
                          <GitPullRequest size={14} className="text-ink-3" aria-hidden />#
                          {pr.number}
                          {pr.draft && <span className="t-small text-ink-3">draft</span>}
                        </button>
                      ) : (
                        <span className="t-small text-ink-3">No pull request</span>
                      )}
                    </span>
                    <span className="w-10 text-end t-body text-ink tabular-nums">
                      {p ? grouped(p.files) : <span className="text-ink-4">–</span>}
                    </span>
                    <span className="flex w-[72px] -space-x-1">
                      {(p?.holders ?? []).map((h) => (
                        <span
                          key={h.login ?? h.name}
                          title={h.name}
                          className="rounded-full ring-2 ring-(--color-bg-page)"
                        >
                          <Avatar login={h.login} name={h.name} size={20} />
                        </span>
                      ))}
                    </span>
                    <span className="flex w-[84px] justify-end">
                      {p && p.conflicts > 0 ? (
                        <span
                          className="inline-flex items-center gap-1 t-body-m"
                          style={{ color: ink("quiet") }}
                        >
                          <TriangleAlert size={13} aria-hidden />
                          {many(p.conflicts, "file", "files")}
                        </span>
                      ) : (
                        <span className="t-body text-ink-4">–</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </Rows>
            <div className="flex min-h-9 items-center justify-between gap-3 border-t border-rule px-2">
              <span className="t-small text-ink-3">
                {sorted.length > LISTED && !all
                  ? `${many(sorted.length - LISTED, "more branch", "more branches")}`
                  : many(sorted.length, "branch", "branches")}
                {bots > 0 ? `, and ${many(bots, "bot branch", "bot branches")} counted apart` : ""}
              </span>
              {sorted.length > LISTED && (
                <MoreLink onClick={() => setAll((a) => !a)}>
                  {all ? "Fewer" : `All ${grouped(sorted.length)}`}
                </MoreLink>
              )}
            </div>
          </div>
        </div>
      )}
      <span className="sr-only">Read at {date(anchor)}</span>
    </>
  );
}

function Conflicts({
  across,
  loading,
  failed,
  none,
}: {
  across: GitConflictsAcross | null;
  loading: boolean;
  failed: boolean;
  none: boolean;
}) {
  const [all, setAll] = useState(false);
  const files = across?.files ?? [];
  const shown = all ? files : files.slice(0, CONFLICTS);
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Likely conflicts with main"
        sub="Files changed on a branch and on main since its fork."
        right={
          files.length > CONFLICTS ? (
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? "Fewer" : `All ${grouped(across?.filesTotal ?? files.length)} files`}
            </MoreLink>
          ) : undefined
        }
      />
      {none ? (
        <SectionState
          kind="clear"
          title="Nothing can collide"
          text="With no branches, no file is changed on both sides."
          minHeight={180}
        />
      ) : failed ? (
        <SectionState kind="error" title="Likely conflicts could not be read" />
      ) : loading || !across ? (
        <SkelRows n={4} avatar={false} />
      ) : files.length === 0 ? (
        <SectionState
          kind="clear"
          title="Nothing is likely to collide"
          text="No branch changes a file the default branch changed after it left."
          minHeight={180}
        />
      ) : (
        <div className="flex flex-col">
          <div className="flex h-7 items-center gap-3 px-2 t-th text-ink-3">
            <span className="flex-1">File, branches</span>
            <span className="w-14 text-end">Branches</span>
            <span className="w-[72px] text-end">On main</span>
            <span className="w-[148px]">Holder</span>
          </div>
          <Rows className="border-t border-rule">
            {shown.map((f) => (
              <div key={f.path} className="flex min-h-[57px] items-center gap-3 px-2 py-2">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <FileCell path={f.path} to={to.file(f.path)} />
                  <span className="ps-6 t-small text-ink-3 [overflow-wrap:anywhere]">
                    {f.branches.join(", ")}
                  </span>
                </span>
                <span className="w-14 text-end t-body text-ink tabular-nums">
                  {grouped(f.branches.length)}
                </span>
                <span className="w-[72px] text-end t-body text-ink tabular-nums">
                  {grouped(f.main)}{" "}
                  <span className="t-small text-ink-3">{f.main === 1 ? "commit" : "commits"}</span>
                </span>
                <span className="flex w-[148px] min-w-0 items-center gap-2">
                  {f.holder && (
                    <>
                      <Avatar login={f.holder.login} name={f.holder.name} size={20} />
                      <PersonLink login={f.holder.login} className="truncate t-body text-ink">
                        {f.holder.name}
                      </PersonLink>
                    </>
                  )}
                </span>
              </div>
            ))}
          </Rows>
        </div>
      )}
    </div>
  );
}

function Abandoned({ rows, anchor }: { rows: readonly Row[]; anchor: number }) {
  const people = useLazyData<People>(rows.length > 0 ? "/api/people" : null, {
    window: "all",
    top: TOP_MAX,
  });
  const state = new Map<string, PresenceKind>();
  for (const p of people.data?.people ?? []) {
    if (p.state && p.person.login) state.set(p.person.login.toLowerCase(), p.state);
    if (p.state) state.set(p.person.name.toLowerCase(), p.state);
  }
  const of = (r: Row): PresenceKind | null =>
    state.get((r.b.login ?? "").toLowerCase()) ?? state.get(r.b.author.toLowerCase()) ?? null;
  const groups = (["active", "quiet", "gone"] as const).map((k) => {
    const mine = rows.filter((r) => of(r) === k);
    const by = new Map<string, number>();
    for (const r of mine) by.set(r.b.author, (by.get(r.b.author) ?? 0) + 1);
    const names = [...by.entries()].sort((a, b) => b[1] - a[1]);
    return { k, n: mine.length, names };
  });
  const oldest = [...rows].sort((a, b) => a.b.at - b.b.at)[0];
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Abandoned"
        sub={
          rows.length > 0
            ? `${grouped(rows.length)} quiet for 90 days, by their author’s Presence.`
            : "Quiet for 90 days, by their author’s Presence."
        }
      />
      {rows.length === 0 ? (
        <SectionState
          kind="clear"
          title="No branch has waited 90 days"
          text="Nothing is left behind."
          minHeight={180}
        />
      ) : !people.data && !people.error ? (
        <SkelRows n={3} avatar={false} />
      ) : (
        <Rows>
          {groups.map((g) => (
            <div key={g.k} className="flex min-h-[57px] items-center gap-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="t-small-m">
                  <Presence of={g.k} compactWord />
                  <span className="ms-1 text-ink-2">authors</span>
                </span>
                <span className="truncate t-small text-ink-3">
                  {g.k === "active"
                    ? "Their authors can still finish or delete them"
                    : g.names.length === 0
                      ? "None"
                      : `${g.names
                          .slice(0, 2)
                          .map(([n, c]) => `${n} ${c}`)
                          .join(
                            ", ",
                          )}${g.names.length > 2 ? `, ${many(g.names.length - 2, "more person", "more people")}` : ""}`}
                </span>
              </span>
              <span className="t-figure-m text-ink tabular-nums">{grouped(g.n)}</span>
            </div>
          ))}
          {oldest && (
            <p className="m-0 flex h-10 items-center t-small text-ink-3">
              The oldest waited since {monthYear(oldest.b.at)},{" "}
              {grouped(Math.floor((anchor - oldest.b.at) / DAY))} days.
            </p>
          )}
        </Rows>
      )}
    </div>
  );
}

/** The Branches screen while its branches are read: the hero, the table and the two queues in their shape. */
export function BranchesSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger rows={7} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={180} h={16} />
          <SkelBars n={12} h={240} />
        </div>
      </div>
      <RuleH />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows n={6} />
      </div>
    </div>
  );
}
