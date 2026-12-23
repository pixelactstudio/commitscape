import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "@untitledui/icons";
import { openBranchesOf, TOP_MAX, type People } from "@commitscape/data";
import { useLazyData } from "../data";
import { Button } from "../ds/Button";
import { PageFailed } from "../ds/frame/Frame";
import { SearchField } from "../ds/SearchField";
import { SkeletonRow } from "../ds/SkeletonRow";
import { grouped } from "../format";
import { gitKey, useGit, type GitSource } from "../git/source";
import { useReader } from "../reader";
import { useRepo } from "../repo";
import { BranchesView, type BranchFilter } from "../branches/BranchesView";
import {
  branchesOf,
  changedLast,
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
  const data = branchesOf(loaded.data, reader.login);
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
      find={route.q ?? route.branch ?? ""}
      filter={FILTERS.includes(route.state ?? "") ? (route.state as BranchFilter) : "all"}
      more={Math.max(0, (route.page ?? 1) - 1)}
      open={OPENED.includes(route.view ?? "") ? (route.view as "all" | "merged" | "silent") : null}
      onFind={(find) => go({ q: find || undefined, branch: undefined, page: undefined }, true)}
      onFilter={(f) => go({ state: f === "all" ? undefined : f, page: undefined }, true)}
      onMore={() => go({ page: (route.page ?? 1) + 1 }, true)}
      onOpen={(open) => go({ view: open ?? undefined }, true)}
    />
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

/** What the Branches page puts in its bar. */
export const branchesBar = (props: NamedProps): ScreenBar => ({
  instead: <BranchesActions {...props} />,
  phoneActions: false,
});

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
      <div className="h-115.5 border-y border-line-default bg-surface-sunken max-sm:h-200" />
      {Array.from({ length: 9 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
