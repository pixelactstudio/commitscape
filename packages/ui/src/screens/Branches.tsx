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
import { AgeColumns, DriftMap } from "../branches/Charts";
import { AGES, ageColumn, median } from "../branches/ages";
import { Donut } from "../charts/Donut";
import { useRepo } from "../story/context";
import { gitKey, useGit } from "../git/source";
import { date, grouped, many } from "../format";
import type { Go } from "../route";
import { EntityLink, PersonLink } from "../kit/link";
import { Avatar, Badge, cx, Fact, FileCell } from "../sheet/atoms";
import * as to from "../to";
import { MoreLink, Segmented } from "../sheet/controls";
import { Col, Columns, Hero, Ledger, RuleH, Rows, SecHead, Section } from "../sheet/layout";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { BRANCH, fill, ink } from "../sheet/tones";
import type { ScreenProps } from "./props";

const DAY = 86_400;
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
  const [view, setView] = useState<"age" | "drift">("age");
  const [column, setColumn] = useState<number | null>(null);
  const viewer = useRepo()?.viewer?.toLowerCase() ?? null;
  const isYours = (r: Row) => viewer !== null && (r.b.login ?? "").toLowerCase() === viewer;
  const clashOf = (r: Row) => per.get(r.position)?.conflicts ?? 0;
  const quiet = median(open.map((r) => (anchor - r.b.at) / DAY));
  const unpulled = open.filter((r) => r.b.pull?.state !== "OPEN").length;
  const pick = (c: number) => {
    setColumn(c);
    document.getElementById("open-branches")?.scrollIntoView({ behavior: "smooth" });
  };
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
              { label: "Waiting", value: grouped(count("waiting")), aux: "30 to 90 days" },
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
        head={
          <SecHead
            title="Every open branch"
            sub={
              view === "age"
                ? "Branches by the time since their last commit. The darker part of a column has a pull request; a ring marks yours."
                : "Days since the last commit against commits behind main. The larger the dot, the more it is ahead; a hollow dot has no pull request."
            }
            right={
              none ? undefined : (
                <Segmented
                  label="Chart"
                  value={view}
                  options={[
                    { value: "age", label: "By age" },
                    { value: "drift", label: "Drift map" },
                  ]}
                  onChange={setView}
                />
              )
            }
          />
        }
        chart={
          none ? (
            <SectionState
              icon={BranchIcon}
              title={`Only ${data.default}`}
              text={`${name} has one branch. Commits go straight to ${data.default}; a branch shows here from its last commit, with how far it is behind.`}
              minHeight={250}
            />
          ) : view === "age" ? (
            <AgeColumns
              rows={open}
              anchor={anchor}
              conflicts={clashOf}
              isYours={isYours}
              onPick={pick}
            />
          ) : (
            <DriftMap rows={open} anchor={anchor} conflicts={clashOf} isYours={isYours} />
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
            <>
              {quiet !== null && (
                <Fact
                  label="Median"
                  value={many(Math.round(quiet), "day", "days")}
                  aux="since the last commit"
                />
              )}
              <Fact
                label="No pull request"
                value={grouped(unpulled)}
                aux={`of ${grouped(open.length)}`}
              />
            </>
          )
        }
        footRight={
          none ? undefined : (
            <MoreLink onClick={() => setView(view === "age" ? "drift" : "age")}>
              {view === "age" ? "Open the drift map" : "Back to the columns"}
            </MoreLink>
          )
        }
        last={none}
      />
      {!none && (
        <>
          <Section label="Open branches" id="open-branches">
            <Col>
              <BranchTable
                rows={open}
                per={per}
                anchor={anchor}
                bots={bots}
                go={go}
                none={none}
                column={column}
                onColumn={setColumn}
                isYours={isYours}
              />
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
        </>
      )}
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
  column,
  onColumn,
  isYours,
}: {
  rows: readonly Row[];
  per: Map<number, GitConflictsAcross["branches"][number]>;
  anchor: number;
  bots: number;
  go: Go;
  none: boolean;
  column: number | null;
  onColumn: (column: number | null) => void;
  isYours: (r: Row) => boolean;
}) {
  const git = useGit();
  const [state, setState] = useState<"all" | BranchState>("all");
  const [all, setAll] = useState(false);
  const count = (s: BranchState) => rows.filter((r) => r.state === s).length;
  const chosen = rows.filter(
    (r) =>
      (state === "all" || r.state === state) &&
      (column === null || ageColumn((anchor - r.b.at) / DAY) === column),
  );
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
        sub={
          column !== null ? (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              {`${AGES[column]?.label ?? ""} since the last commit, sorted by the files they would collide on.`}
              <MoreLink onClick={() => onColumn(null)}>Every age</MoreLink>
            </span>
          ) : (
            "Sorted by the files they would collide on."
          )
        }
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
                  <div
                    key={r.b.name}
                    className={cx(
                      "flex min-h-[52px] items-center gap-4 px-2",
                      isYours(r) && "bg-brand-50",
                    )}
                  >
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
        <>
          <Donut
            label="Abandoned branches by their author's Presence"
            size={128}
            thick={16}
            figure={grouped(rows.length)}
            unit="branches"
            parts={groups.map((g) => ({
              label: g.k === "active" ? "Author Active" : WORDS[g.k],
              value: g.n,
              colour: fill(g.k),
              note:
                g.k === "active"
                  ? "Can still be finished or deleted"
                  : g.names.length === 0
                    ? undefined
                    : `${g.names
                        .slice(0, 2)
                        .map(([n, c]) => `${n} ${c}`)
                        .join(
                          ", ",
                        )}${g.names.length > 2 ? `, ${many(g.names.length - 2, "more person", "more people")}` : ""}`,
            }))}
          />
          {oldest && (
            <p className="m-0 t-small text-ink-3">
              The oldest waited since {monthYear(oldest.b.at)},{" "}
              {grouped(Math.floor((anchor - oldest.b.at) / DAY))} days.
            </p>
          )}
        </>
      )}
    </div>
  );
}

const WORDS: Record<PresenceKind, string> = { active: "Active", quiet: "Quiet", gone: "Gone" };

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
