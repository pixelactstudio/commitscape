import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "@untitledui/icons";
import { openBranchesOf, TOP_MAX, type GitBranches, type People } from "@commitscape/data";
import { useLazyData } from "../data";
import { Button } from "../ds/Button";
import { PageFailed } from "../ds/frame/Frame";
import { useReportClock } from "../ds/now";
import { SearchField } from "../ds/SearchField";
import { SkeletonRow } from "../ds/SkeletonRow";
import { WaitingPane } from "../ds/waiting";
import { grouped } from "../format";
import { gitKey, useGit, type GitSource } from "../git/source";
import { useReader } from "../reader";
import { useRepo } from "../repo";
import {
  BranchPage,
  branchOnGitHub,
  NoBranch,
  type BranchDetailState,
} from "../branches/BranchPage";
import { BranchesView, type BranchFilter } from "../branches/BranchesView";
import {
  branchesOf,
  changedLast,
  factsOf,
  forkNote,
  RANKED_OVER,
  silentBranches,
  type SilentBranch,
} from "../branches/model";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";

const FILTERS: readonly string[] = ["flight", "waiting", "abandoned"] satisfies BranchFilter[];
const OPENED: readonly string[] = ["all", "merged", "silent"];

const asked = (git: GitSource) => ({
  queryKey: gitKey(git, "branches"),
  queryFn: () => git.branches(),
  staleTime: Infinity,
  retry: 1,
});

function ChangedLast({ branch }: { branch: SilentBranch }) {
  const git = useGit();
  const { data } = useQuery({
    queryKey: gitKey(git, "branch-insight", branch.position),
    queryFn: () => git.branchInsight(branch.position),
    staleTime: Infinity,
    retry: false,
  });
  const name = data ? changedLast(data.holders, branch) : null;
  return name ? <>{name} changed the same files last.</> : null;
}

/** The Branches screen: what is in flight and what is not moving, what can be deleted and what nobody is on. */
export function BranchesScreen({ route, go }: ScreenProps) {
  const git = useGit();
  const repo = useRepo();
  const reader = useReader();
  const { now } = useReportClock();
  const loaded = useQuery(asked(git));
  const people = useLazyData<People>("/api/people", { window: "all", top: TOP_MAX });
  const forks = useQuery({
    queryKey: gitKey(git, "fork-pulls"),
    queryFn: () => git.forkPulls?.() ?? Promise.resolve(0),
    enabled: !!git.forkPulls,
    staleTime: 60_000,
    retry: false,
  });
  if (loaded.isError)
    return (
      <PageFailed words="The branches could not be read." onRetry={() => void loaded.refetch()} />
    );
  if (!loaded.data) return <BranchesSkeleton />;
  if (route.branch !== undefined)
    return <OneBranch data={loaded.data} name={route.branch} go={go} />;
  const data = branchesOf(loaded.data, reader.login, now);
  const name = repo?.name ?? git.github.split("/").at(-1) ?? "this repository";
  return (
    <BranchesView
      data={data}
      github={git.github}
      repo={name}
      silent={people.data ? silentBranches(data, people.data.people) : null}
      changedBy={(b) => <ChangedLast branch={b} />}
      forks={
        forks.data
          ? forkNote(
              forks.data,
              name,
              data.open.some((b) => b.pull !== null),
            )
          : null
      }
      find={route.q ?? ""}
      group={route.author ?? null}
      filter={FILTERS.includes(route.state ?? "") ? (route.state as BranchFilter) : "all"}
      more={Math.max(0, (route.page ?? 1) - 1)}
      open={OPENED.includes(route.view ?? "") ? (route.view as "all" | "merged" | "silent") : null}
      onFind={(find) => go({ q: find || undefined, page: undefined }, true)}
      onGroup={(group) =>
        go(
          {
            author: group?.author,
            state: group?.state,
            q: undefined,
            page: undefined,
          },
          true,
        )
      }
      onFilter={(f) => go({ state: f === "all" ? undefined : f, page: undefined }, true)}
      onMore={() => go({ page: (route.page ?? 1) + 1 }, true)}
      onOpen={(open) => go({ view: open ?? undefined }, true)}
    />
  );
}

function OneBranch({ data, name, go }: { data: GitBranches; name: string; go: ScreenProps["go"] }) {
  const git = useGit();
  const repo = useRepo();
  const reader = useReader();
  const { now } = useReportClock();
  const facts = factsOf(data, name, reader.login, now);
  const position = facts?.position ?? -1;
  const open = !!facts && facts.state !== "merged";
  const nothingKept = !!git.branchLive && data.branches[position]?.ticks === undefined;
  const detail = useQuery({
    queryKey: gitKey(git, "branch", position),
    queryFn: () => git.branch(position),
    enabled: open && !nothingKept,
    staleTime: Infinity,
    retry: false,
  });
  const live = useQuery({
    queryKey: gitKey(git, "branch-live", name),
    queryFn: () => git.branchLive!(name),
    enabled: open && !!git.branchLive && (nothingKept || detail.isError),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const insight = useQuery({
    queryKey: gitKey(git, "branch-insight", position),
    queryFn: () => git.branchInsight(position),
    enabled: open,
    staleTime: Infinity,
    retry: false,
  });
  const back = () => go({ branch: undefined }, true);
  if (!facts) return <NoBranch name={name} onBranches={back} />;
  const read: BranchDetailState = detail.data
    ? { state: "kept", detail: detail.data }
    : live.data
      ? live.data.read
        ? { state: "kept", detail: live.data.detail, live: true, cut: live.data.cut }
        : { state: "signed-out" }
      : live.isError
        ? { state: "failed", message: live.error.message }
        : live.isPending && live.fetchStatus !== "idle"
          ? { state: "loading" }
          : detail.isError || nothingKept
            ? { state: "missing" }
            : { state: "loading" };
  return (
    <BranchPage
      facts={facts}
      github={git.github}
      repo={repo?.name ?? git.github.split("/").at(-1) ?? "this repository"}
      detail={read}
      conflicts={insight.data?.conflicts ?? null}
      onBranches={back}
    />
  );
}

function BranchActions({ branch }: { branch: string }) {
  const git = useGit();
  return (
    <Button
      href={branchOnGitHub(git.github, branch)}
      trailing={ArrowUpRight}
      className="max-sm:hidden"
    >
      Open on GitHub
    </Button>
  );
}

/** What the Branches page bar holds: the field that finds a branch and the way to GitHub. */
function BranchesActions({ route, go }: ScreenProps) {
  const git = useGit();
  const { data } = useQuery(asked(git));
  const [find, setFind] = useState(route.q ?? route.branch ?? "");
  const [asking, setAsking] = useState(route.q);
  if (route.q !== asking) {
    setAsking(route.q);
    if (!route.q) setFind(route.branch ?? "");
  }
  const count = data ? openBranchesOf(data) : 0;
  return (
    <>
      {count > 1 && (
        <SearchField
          label={count > RANKED_OVER ? `Find one of ${grouped(count)}` : "Find a branch"}
          value={find}
          onChange={(value) => {
            setFind(value);
            go({ q: value || undefined, branch: undefined, page: undefined }, true);
          }}
          className="w-50! max-sm:hidden"
        />
      )}
      <Button href={`${git.github}/branches`} trailing={ArrowUpRight} className="max-sm:hidden">
        Open on GitHub
      </Button>
    </>
  );
}

/** What the Branches page puts in its bar: the field that finds a branch, or one branch's name with the way back and the way to GitHub. */
export const branchesBar = (props: NamedProps): ScreenBar => {
  const { route, hrefOf } = props;
  if (route.branch === undefined)
    return { instead: <BranchesActions {...props} />, phoneActions: false };
  return {
    title: route.branch,
    crumb: { page: "Branches", href: hrefOf({ screen: "branches", branch: undefined }) },
    instead: <BranchActions branch={route.branch} />,
    phoneActions: false,
  };
};

/** The Branches screen while its branches are read, in its final shape. */
export function BranchesSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading the branches"
      className="flex w-full flex-col"
    >
      <div className="flex flex-col gap-1 px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-5">
        <span className="h-8.5 w-120 max-w-full rounded-sm bg-data-track" />
        <span className="h-5 w-160 max-w-full rounded-sm bg-data-track" />
      </div>
      <div className="border-y border-line-default">
        <WaitingPane height={560} rows={12} shape="one" words="Reading the branches" />
      </div>
      {Array.from({ length: 9 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
