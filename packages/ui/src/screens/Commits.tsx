import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "@untitledui/icons";
import type { CommitPage } from "@commitscape/data";
import { CopySha } from "../commits/Peek";
import { commitRowOptions } from "../commits/queries";
import { DAY } from "../commits/stream";
import { useSource } from "../data";
import { IconButton, WaitingPane } from "../ds";
import { PageBar } from "../ds/frame/PageBar";
import { useShortcuts } from "../keys";
import { screenRoute, TITLES, type Go } from "../route";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";
import { CommitList, OneCommit } from "./parts";

/** The Commits screen: the list by day, or one commit's page when the address names one. */
export function Commits({ meta, route, go }: ScreenProps) {
  return route.sha ? (
    <OneCommit key={route.sha} sha={route.sha} meta={meta} route={route} go={go} />
  ) : (
    <CommitList meta={meta} route={route} go={go} />
  );
}

/** The newer and older commit beside the one on the page, found from where it stands in the history. */
function useNeighbours(sha: string) {
  const source = useSource();
  const found = useQuery(commitRowOptions(source, sha));
  const row = found.data?.rows[0];
  const near = (query: { from?: number; to?: number; limit: number }) => ({
    queryKey: ["commits", source.id, { ...query, mainline: 1 as const, merges: 0 as const }],
    queryFn: () => source.commits({ ...query, mainline: 1, merges: 0 }),
    enabled: !!row,
    staleTime: Infinity,
    retry: false,
  });
  const older = useQuery(near({ to: row?.landed, limit: 3 }));
  const newer = useQuery(
    near({ from: row?.landed, to: (row?.landed ?? 0) + 30 * DAY, limit: 200 }),
  );
  const next = (page: CommitPage | undefined, by: 1 | -1) => {
    const rows = page?.rows ?? [];
    const at = rows.findIndex((r) => r.sha === row?.sha);
    return at < 0 ? undefined : rows[at + by]?.sha;
  };
  return { older: next(older.data, 1), newer: next(newer.data, -1) };
}

/** The way to the newer and the older commit, on the page bar of one commit; J and K do the same. */
function CommitSteps({ sha, go }: { sha: string; go: Go }) {
  const { older, newer } = useNeighbours(sha);
  const open = (next: string | undefined) =>
    next ? () => go({ sha: next, path: undefined }) : undefined;
  const steps = { older: open(older), newer: open(newer) };
  useShortcuts({ j: () => steps.older?.(), k: () => steps.newer?.() });
  return (
    <span className="flex gap-1">
      <IconButton
        size="xs"
        icon={ChevronUp}
        label="Newer commit (K)"
        onClick={steps.newer}
        disabled={!steps.newer}
      />
      <IconButton
        size="xs"
        icon={ChevronDown}
        label="Older commit (J)"
        onClick={steps.older}
        disabled={!steps.older}
      />
    </span>
  );
}

/** The copy of a commit's id beside its name on the page bar. */
function CommitId({ sha }: { sha: string }) {
  const source = useSource();
  const found = useQuery(commitRowOptions(source, sha));
  return <CopySha sha={found.data?.rows[0]?.sha ?? sha} />;
}

/** One commit's page bar: its short id, the way back to Commits and to the commits beside it. */
export function commitBar({ route, go, link }: BarProps): OwnBar | null {
  const sha = route.sha;
  if (!sha) return null;
  return {
    bar: (
      <PageBar
        title={sha.slice(0, 7)}
        crumb={{ page: TITLES.commits, href: link(screenRoute(route, "commits")) }}
        beside={<CommitId sha={sha} />}
        actions={<CommitSteps sha={sha} go={go} />}
        backOnly
      />
    ),
    page: `Commit ${sha.slice(0, 7)}`,
  };
}

/** The Commits screen while it is read: its heading, the search and rows of commits in their shape, down to the foot of the window. */
export function CommitsLoading() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 px-6 pt-7 pb-5 max-sm:px-4">
        <span aria-hidden className="my-1 h-6.5 w-80 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="my-1 h-3 w-96 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-10 w-full rounded-md bg-data-track" />
      </div>
      <div className="border-t border-line-default">
        <WaitingPane
          height="calc(100dvh - 13rem)"
          rows={24}
          shape="one"
          rowClassName="h-11"
          words="Reading commits"
        />
      </div>
    </div>
  );
}
