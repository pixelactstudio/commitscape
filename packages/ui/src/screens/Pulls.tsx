import { useQuery } from "@tanstack/react-query";
import { grouped } from "../format";
import { useGit } from "../git/source";
import type { BoardAbout } from "../pulls/briefs";
import { BoardSkeletonView } from "../pulls/Skeleton";
import { GitHubAction, PullBar, PullsBar } from "../pulls/PullsBar";
import { boardAboutQuery } from "../pulls/queries";
import type { Route } from "../route";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";
import { OnePull, PullLists, PullsTime } from "./parts";
import { tabHrefs, viewOf } from "./pulls/links";

/** The Pull requests page's bar, and on one pull request its number for the phone's bar. */
export function pullsBar(props: BarProps): OwnBar {
  const { pr } = props.route;
  return {
    bar: <PullsBarFor {...props} />,
    ...(pr === undefined ? {} : { page: `Pull request ${pr}` }),
  };
}

/** The Pull requests page's head: its views with their counts and the way to GitHub, or on one pull request the way back and to its neighbours. */
function PullsBarFor({ route, window, actions, share }: BarProps) {
  const git = useGit();
  const about = route.pr === undefined ? [] : [route.pr];
  const board = useQuery(boardAboutQuery(git, ...about));
  if (route.pr !== undefined) return <OneBar route={route} board={board.data} />;
  const view = viewOf(route);
  return (
    <PullsBar
      view={view}
      counts={board.data?.counts ?? null}
      hrefs={tabHrefs(git.href.bind(git), route)}
      actions={
        view === "time" ? (
          <>
            {window}
            {share ?? actions}
          </>
        ) : (
          <>
            {view !== "open" && window}
            <GitHubAction href={`${git.github}/pulls`} />
          </>
        )
      }
    />
  );
}

function neighbours(board: BoardAbout | undefined, number: number) {
  const row = board?.order.find((r) => r.number === number);
  if (!board || !row) return null;
  const own = board.order.filter((r) => r.group === row.group);
  const at = own.findIndex((r) => r.number === number);
  return { row, at, own };
}

function OneBar({ route, board }: { route: Route; board: BoardAbout | undefined }) {
  const git = useGit();
  const number = route.pr as number;
  const found = neighbours(board, number);
  const to = (r: { number: number } | undefined) =>
    r ? git.href({ ...route, pr: r.number }) : undefined;
  const words: Record<string, string> = {
    you: "that wait for you",
    first_review: "that need a first review",
    reviewers: "with reviewers",
    author: "with the author",
    merge: "ready to merge",
    idle: "that are Idle",
  };
  return (
    <PullBar
      number={number}
      back={git.href({ ...route, pr: undefined, tab: undefined })}
      place={
        found
          ? `${grouped(found.at + 1)} of ${grouped(found.own.length)} ${words[found.row.group]}`
          : undefined
      }
      previous={to(found?.own[found.at - 1])}
      next={to(found?.own[found.at + 1])}
    />
  );
}

/** The repository's pull requests: the open ones by who acts next, the merged and closed ones, how long they take, or the one the address names. */
export function PullsScreen(props: ScreenProps) {
  const { route } = props;
  if (route.pr !== undefined) return <OnePull {...props} number={route.pr} />;
  const view = viewOf(route);
  if (view === "time") return <PullsTime {...props} />;
  return <PullLists {...props} view={view} />;
}

/** The Pull requests screen while its first answer is read, in the shape of the view the address asks for. */
export function PullsSkeleton() {
  return <BoardSkeletonView />;
}
