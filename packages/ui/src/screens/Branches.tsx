import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  GitBranch as BranchIcon,
  GitBranchPlus,
  GitPullRequest,
  TriangleAlert,
  Users,
} from "lucide-react";
import {
  branchStateOf,
  type BranchState,
  type GitBranch,
  type GitBranches,
  type GitConflictsAcross,
} from "@commitscape/data";
import { AgeColumns, DriftMap } from "../branches/Charts";
import { AGES, ageColumn, median } from "../branches/ages";
import { useRepo } from "../story/context";
import { gitKey, useGit } from "../git/source";
import { date, grouped, many } from "../format";
import type { Go } from "../route";
import { EntityLink, PersonLink } from "../kit/link";
import { Avatar, Badge, Fact } from "../sheet/atoms";
import * as to from "../to";
import { MoreLink, Segmented } from "../sheet/controls";
import { DataTable, type DataColumn, type DataSort } from "../sheet/DataTable";
import { FilterChip, FilterSelect } from "../sheet/filters";
import { Col, Hero, Ledger, RuleH, SecHead, Section } from "../sheet/layout";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { BRANCH, ink } from "../sheet/tones";
import type { ScreenProps } from "./props";

const DAY = 86_400;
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
          <Section label="Open branches" id="open-branches" last>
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
  const [author, setAuthor] = useState<string | null>(null);
  const [pulled, setPulled] = useState<string | null>(null);
  const [sort, setSort] = useState<DataSort | null>({ key: "conflicts", dir: "desc" });
  const [page, setPage] = useState(1);
  const count = (s: BranchState) => rows.filter((r) => r.state === s).length;
  const clash = (r: Row) => per.get(r.position)?.conflicts ?? 0;
  const files = (r: Row) => per.get(r.position)?.files ?? 0;
  const hasPull = (r: Row) => r.b.pull?.state === "OPEN";
  const authors = useMemo(() => {
    const by = new Map<string, { name: string; login: string | null; n: number }>();
    for (const r of rows) {
      const k = r.b.login ?? r.b.author;
      const had = by.get(k);
      by.set(k, { name: r.b.author, login: r.b.login, n: (had?.n ?? 0) + 1 });
    }
    return [...by.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [rows]);
  const chosen = rows
    .filter(
      (r) =>
        (state === "all" || r.state === state) &&
        (column === null || ageColumn((anchor - r.b.at) / DAY) === column) &&
        (author === null || (r.b.login ?? r.b.author) === author) &&
        (pulled === null || (pulled === "yes") === hasPull(r)),
    )
    .sort((a, b) => clash(b) - clash(a) || a.b.behind - b.b.behind || b.b.at - a.b.at);
  const reset =
    <V,>(set: (v: V) => void) =>
    (v: V) => {
      set(v);
      setPage(1);
    };
  const columns: DataColumn<Row>[] = [
    {
      key: "name",
      header: "Branch",
      sort: (a, b) => a.b.name.localeCompare(b.b.name),
      first: "asc",
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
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
      ),
    },
    {
      key: "state",
      header: "State",
      width: 100,
      sort: (a, b) => b.b.at - a.b.at,
      first: "asc",
      cell: (r) => <Badge tone={BRANCH[r.state]}>{WORD[r.state]}</Badge>,
    },
    {
      key: "behind",
      header: "Behind main, ahead",
      width: 216,
      align: "end",
      sort: (a, b) => a.b.behind - b.b.behind,
      cell: (r) => <AheadBehind ahead={r.b.ahead} behind={r.b.behind} />,
    },
    {
      key: "pull",
      header: "Pull request",
      width: 128,
      cell: (r) => {
        const pr = hasPull(r) ? r.b.pull : null;
        return pr ? (
          <button
            type="button"
            onClick={() => go({ screen: "pulls", pr: pr.number })}
            className="plain-button inline-flex items-center gap-1.5 t-body text-ink hover:underline"
          >
            <GitPullRequest size={14} className="text-ink-3" aria-hidden />#{pr.number}
            {pr.draft && <span className="t-small text-ink-3">draft</span>}
          </button>
        ) : (
          <span className="t-small text-ink-3">No pull request</span>
        );
      },
    },
    {
      key: "files",
      header: "Files",
      width: 64,
      align: "end",
      sort: (a, b) => files(a) - files(b),
      cell: (r) => {
        const p = per.get(r.position);
        return (
          <span className="t-body text-ink tabular-nums">
            {p ? grouped(p.files) : <span className="text-ink-4">–</span>}
          </span>
        );
      },
    },
    {
      key: "holders",
      header: "Holders",
      width: 88,
      cell: (r) => (
        <span className="flex -space-x-1">
          {(per.get(r.position)?.holders ?? []).map((h) => (
            <span
              key={h.login ?? h.name}
              title={h.name}
              className="rounded-full ring-2 ring-(--color-bg-page)"
            >
              <Avatar login={h.login} name={h.name} size={20} />
            </span>
          ))}
        </span>
      ),
    },
    {
      key: "conflicts",
      header: "Conflicts",
      width: 104,
      align: "end",
      sort: (a, b) => clash(a) - clash(b),
      cell: (r) =>
        clash(r) > 0 ? (
          <span
            className="inline-flex items-center gap-1 t-body-m whitespace-nowrap"
            style={{ color: ink("quiet") }}
          >
            <TriangleAlert size={13} aria-hidden />
            {many(clash(r), "file", "files")}
          </span>
        ) : (
          <span className="t-body text-ink-4">–</span>
        ),
    },
  ];
  const filtered = state !== "all" || author !== null || pulled !== null || column !== null;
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
      />
      {none ? (
        <SectionState
          icon={GitBranchPlus}
          title="No branches besides the default one"
          text="Push a branch and it shows here with how far it is behind and what it would collide on."
          minHeight={200}
        />
      ) : (
        <DataTable
          label="Open branches"
          noun={["branch", "branches"]}
          columns={columns}
          rows={chosen}
          rowKey={(r) => r.b.name}
          rowClass={(r) => isYours(r) && "bg-brand-50"}
          minWidth={920}
          sort={sort}
          onSort={setSort}
          page={page}
          onPage={setPage}
          search={{
            label: "Find branches by name or author",
            placeholder: "Branch or author",
            match: (r, words) =>
              r.b.name.toLowerCase().includes(words) ||
              r.b.author.toLowerCase().includes(words) ||
              (r.b.login ?? "").toLowerCase().includes(words),
          }}
          lead={
            <Segmented
              label="State"
              value={state}
              options={[
                { value: "all", label: "All", count: grouped(rows.length) },
                { value: "flight", label: "In flight", count: grouped(count("flight")) },
                { value: "waiting", label: "Waiting", count: grouped(count("waiting")) },
                { value: "abandoned", label: "Abandoned", count: grouped(count("abandoned")) },
              ]}
              onChange={reset(setState)}
            />
          }
          filters={
            <>
              {column !== null && (
                <FilterChip label="Every age" onClear={() => onColumn(null)}>
                  {AGES[column]?.label}
                </FilterChip>
              )}
              <FilterSelect
                label="Author"
                icon={Users}
                all="Anyone"
                value={author}
                search="Find a person"
                options={authors.map(([k, a]) => ({
                  value: k,
                  label: a.name,
                  hint: grouped(a.n),
                  lead: <Avatar login={a.login} name={a.name} size={16} />,
                }))}
                onChange={reset(setAuthor)}
              />
              <FilterSelect
                label="Pull request"
                icon={GitPullRequest}
                all="Any"
                value={pulled}
                options={[
                  { value: "yes", label: "With a pull request" },
                  { value: "no", label: "No pull request" },
                ]}
                onChange={reset(setPulled)}
              />
            </>
          }
          empty={
            <SectionState
              kind={filtered ? "empty" : "clear"}
              title={filtered ? "No branch matches" : "No open branch"}
              text={filtered ? "Try another state, author or age." : undefined}
              action={
                filtered
                  ? {
                      label: "Clear the filters",
                      onClick: () => {
                        setState("all");
                        setAuthor(null);
                        setPulled(null);
                        onColumn(null);
                        setPage(1);
                      },
                    }
                  : undefined
              }
              minHeight={180}
            />
          }
          foot={
            bots > 0 ? (
              <span className="t-small text-ink-3">
                {many(bots, "bot branch", "bot branches")} counted apart
              </span>
            ) : undefined
          }
        />
      )}
      <span className="sr-only">Read at {date(anchor)}</span>
    </>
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
