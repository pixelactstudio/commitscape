import type { Params } from "@commitscape/data";
import { later } from "../later";
import type { ListState } from "../pulls/ListView";
import type { Route } from "../route";
import type { ScreenProps } from "./props";
import { viewOf } from "./pulls/links";

type Own = Pick<ScreenProps, "meta" | "route" | "go">;

export const Everyone = later<ScreenProps>(() => import("./people/Everyone").then((m) => m.Everyone));

export const PersonScreen = later<ScreenProps & { id: number }>(() =>
  import("./Person").then((m) => m.PersonScreen),
);

export const PersonName = later<{ params: Params; id: number }>(() =>
  import("./Person").then((m) => m.PersonName),
);

export const CommitList = later<Own>(() => import("./commits/CommitList").then((m) => m.CommitList));

export const OneCommit = later<Own & { sha: string }>(() =>
  import("./commits/OneCommit").then((m) => m.OneCommit),
);

export const PullLists = later<ScreenProps & { view: ListState }>(() =>
  import("./pulls/PullLists").then((m) => m.PullLists),
);

export const PullsTime = later<ScreenProps>(() =>
  import("./pulls/PullsTime").then((m) => m.PullsTime),
);

export const OnePull = later<ScreenProps & { number: number }>(() =>
  import("./pulls/OnePull").then((m) => m.OnePull),
);

/** The parts of a screen that an address asks for, where a screen shows a list or one thing of it. */
export function partsOf(route: Route): { load: () => Promise<void> }[] {
  if (route.screen === "people")
    return route.id === undefined ? [Everyone] : [PersonScreen, PersonName];
  if (route.screen === "commits") return [route.sha ? OneCommit : CommitList];
  if (route.screen === "pulls")
    return [
      route.pr !== undefined ? OnePull : viewOf(route) === "time" ? PullsTime : PullLists,
    ];
  return [];
}
