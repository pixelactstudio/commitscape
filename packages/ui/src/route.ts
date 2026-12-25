import { TOP_MAX, type Params } from "@commitscape/data";
import type { Meta } from "@commitscape/data";
import { activityWeek, crowdNames } from "./briefs";
import type { Asked } from "./data";
import { TERRAIN } from "./words";

/** Every Report screen, one entry each, in the sidebar's order: its title, its group there, whether it needs the Site's git data or reads no Window, whether the sidebar leaves it out, whether it puts views of its own into the page bar, and the Window it opens on when none is chosen. Its view, icon and skeleton go in `screens/registry.tsx`. */
export const SCREEN_LIST = [
  { screen: "overview", title: "Overview", group: "Story" },
  { screen: "universe", title: TERRAIN, group: "Story", opens: "1y", tabs: true },
  { screen: "people", title: "People", group: "Story" },
  { screen: "activity", title: "Activity", group: "Story" },
  { screen: "pulls", title: "Pull requests", group: "Work", git: true },
  { screen: "commits", title: "Commits", group: "Work", unwindowed: true },
  { screen: "branches", title: "Branches", group: "Work", git: true, unwindowed: true },
  { screen: "releases", title: "Releases", group: "Work", unwindowed: true },
  { screen: "issues", title: "Issues", group: "Work", git: true, hidden: true },
  {
    screen: "digest",
    title: "Last week",
    group: "Work",
    git: true,
    unwindowed: true,
    hidden: true,
  },
  { screen: "code", title: "Files", group: "Code", git: true, opens: "1y" },
  { screen: "risk", title: "Risk", group: "Code", opens: "1y" },
  { screen: "deps", title: "Dependencies", group: "Code", unwindowed: true },
  { screen: "vitals", title: "Vitals", group: "Code", unwindowed: true },
] as const satisfies readonly ScreenEntry[];

type ScreenEntry = {
  screen: string;
  title: string;
  group: Group;
  git?: boolean;
  unwindowed?: boolean;
  opens?: string;
  hidden?: boolean;
  tabs?: boolean;
};

const GROUP_ORDER = ["Story", "Work", "Code"] as const;

type Group = (typeof GROUP_ORDER)[number];

export type Screen = (typeof SCREEN_LIST)[number]["screen"];

const ENTRIES: readonly (ScreenEntry & { screen: Screen })[] = SCREEN_LIST;

/** The sidebar's groups as they are drawn; a hidden screen is reached by its address and by search. */
export const GROUPS: readonly { title: string; screens: readonly Screen[] }[] = GROUP_ORDER.map(
  (title) => ({
    title,
    screens: ENTRIES.filter((e) => e.group === title && !e.hidden).map((e) => e.screen),
  }),
);

export const SCREENS: readonly Screen[] = ENTRIES.map((e) => e.screen);

export const GIT_SCREENS: readonly Screen[] = ENTRIES.filter((e) => e.git).map((e) => e.screen);

const WITHOUT_GIT = SCREENS.filter((s) => !GIT_SCREENS.includes(s));

/** The screens a Report has: the git ones only where the Site kept git data. */
export function screensOf(git: boolean): readonly Screen[] {
  return git ? SCREENS : WITHOUT_GIT;
}

export const UNWINDOWED: ReadonlySet<Screen> = new Set(
  ENTRIES.filter((e) => e.unwindowed).map((e) => e.screen),
);

export const TABBED: ReadonlySet<Screen> = new Set(
  ENTRIES.filter((e) => e.tabs).map((e) => e.screen),
);

const OPENS: Partial<Record<Screen, string>> = Object.fromEntries(
  ENTRIES.flatMap((e) => (e.opens ? [[e.screen, e.opens]] : [])),
);

/** The Window a screen reads: the one chosen, else the one the screen opens on when the Report has it, else the Report's own. */
export function windowOf(
  route: Pick<Route, "screen" | "window">,
  meta: Pick<Meta, "window" | "windows">,
): string {
  if (route.window) return route.window;
  const opens = OPENS[route.screen];
  return opens && meta.windows.includes(opens) ? opens : meta.window;
}

export const TITLES = Object.fromEntries(ENTRIES.map((e) => [e.screen, e.title])) as Record<
  Screen,
  string
>;

export type Route = {
  screen: Screen;
  window?: string;
  from?: number;
  to?: number;
  person?: number;
  folder?: string;
  id?: number;
  path?: string;
  file?: string;
  q?: string;
  who?: number;
  since?: number;
  until?: number;
  weekday?: number;
  hour?: number;
  merges?: string;
  branches?: string;
  kind?: string;
  scope?: string;
  rank?: string;
  card?: string;
  concept?: string;
  at?: number;
  cam?: string;
  line?: number;
  /** The last line of a chosen range, from `line`. */
  end?: number;
  lang?: string;
  pr?: number;
  issue?: number;
  page?: number;
  per?: number;
  year?: number;
  branch?: string;
  under?: string;
  state?: string;
  by?: string;
  tab?: string;
  code?: string;
  view?: string;
  author?: string;
  prefix?: string;
  bots?: string;
  lens?: string;
  label?: string;
  size?: string;
  review?: string;
  stale?: string;
  draft?: string;
  tag?: string;
  base?: string;
  status?: string;
  eco?: string;
  prio?: string;
  level?: string;
  use?: string;
  find?: string;
  roles?: string;
  froles?: string;
  fpage?: number;
  family?: string;
  channel?: string;
  rline?: string;
  held?: string;
  sha?: string;
  /** The commit picked beside the Commit List, or "none" once it was closed. */
  peek?: string;
  reviewer?: string;
};

export type Drill = Pick<
  Route,
  "who" | "since" | "until" | "weekday" | "hour" | "merges" | "under" | "kind" | "scope"
>;

export const NO_DRILL: Drill = {
  who: undefined,
  since: undefined,
  until: undefined,
  weekday: undefined,
  hour: undefined,
  merges: undefined,
  under: undefined,
  kind: undefined,
  scope: undefined,
};

export const NO_GIT: Pick<
  Route,
  | "line"
  | "end"
  | "pr"
  | "issue"
  | "page"
  | "per"
  | "branch"
  | "state"
  | "by"
  | "tab"
  | "author"
  | "prefix"
  | "bots"
  | "label"
  | "size"
  | "review"
  | "stale"
  | "draft"
  | "reviewer"
> = {
  line: undefined,
  end: undefined,
  pr: undefined,
  issue: undefined,
  page: undefined,
  per: undefined,
  branch: undefined,
  state: undefined,
  by: undefined,
  tab: undefined,
  author: undefined,
  prefix: undefined,
  bots: undefined,
  label: undefined,
  size: undefined,
  review: undefined,
  stale: undefined,
  draft: undefined,
  reviewer: undefined,
};

const NUMBERS = [
  "from",
  "to",
  "person",
  "id",
  "who",
  "since",
  "until",
  "weekday",
  "hour",
  "at",
  "line",
  "end",
  "pr",
  "issue",
  "page",
  "per",
  "fpage",
  "year",
] as const;
const TEXTS = [
  "window",
  "folder",
  "path",
  "file",
  "q",
  "merges",
  "branches",
  "kind",
  "scope",
  "rank",
  "card",
  "concept",
  "cam",
  "branch",
  "under",
  "state",
  "by",
  "tab",
  "code",
  "view",
  "author",
  "prefix",
  "bots",
  "lens",
  "label",
  "size",
  "review",
  "stale",
  "draft",
  "tag",
  "base",
  "status",
  "eco",
  "prio",
  "level",
  "use",
  "find",
  "roles",
  "froles",
  "family",
  "channel",
  "rline",
  "held",
  "sha",
  "peek",
  "reviewer",
  "lang",
] as const;

export function toRoute(search: Record<string, unknown>): Route {
  const asked = search.screen === "map" ? "risk" : search.screen;
  const screen = (SCREENS as readonly unknown[]).includes(asked) ? (asked as Screen) : "overview";
  const route: Route = { screen };
  for (const k of NUMBERS) {
    const v = search[k];
    if (v !== null && v !== "" && v !== undefined && Number.isFinite(Number(v)))
      route[k] = Number(v);
  }
  for (const k of TEXTS) {
    const v = search[k];
    if (typeof v === "string" && v !== "") route[k] = v;
    else if (typeof v === "number") route[k] = String(v);
  }
  if (route.sha !== undefined) {
    route.screen = "commits";
    delete route.code;
  } else if (route.screen === "code" || route.code !== undefined) {
    route.screen = "code";
    route.code ??= route.path ?? "/";
    delete route.path;
  }
  return route;
}

export type Go = (change: Partial<Route>, replace?: boolean) => void;

/** Where a screen opens from the one on view: the Window and filters kept, everything that belongs to one screen dropped. */
export function screenRoute(route: Route, screen: Screen): Route {
  const fromGit = GIT_SCREENS.includes(route.screen);
  const fromRisk =
    route.screen === "risk"
      ? { rank: undefined, lens: undefined, roles: undefined, froles: undefined, fpage: undefined }
      : {};
  const fromDeps =
    route.screen === "deps"
      ? { prio: undefined, level: undefined, use: undefined, find: undefined }
      : {};
  const fromPeople = route.screen === "people" ? { find: undefined, year: undefined } : {};
  const fromCode =
    route.screen === "code" ? { find: undefined, roles: undefined, lang: undefined } : {};
  return {
    ...route,
    screen,
    id: undefined,
    file: undefined,
    tag: undefined,
    base: undefined,
    family: undefined,
    channel: undefined,
    rline: undefined,
    held: undefined,
    sha: undefined,
    peek: undefined,
    status: undefined,
    eco: undefined,
    ...fromRisk,
    ...fromDeps,
    ...fromPeople,
    ...fromCode,
    ...NO_DRILL,
    ...NO_GIT,
    ...(fromGit ? { q: undefined } : {}),
    path: undefined,
    view: undefined,
    code: screen === "code" ? (route.screen === "code" ? (route.code ?? "/") : "/") : undefined,
    line: screen === "code" && route.screen === "code" ? route.line : undefined,
    end: screen === "code" && route.screen === "code" ? route.end : undefined,
  };
}

/** A route as an address's query string, with a leading "?" when it has anything in it. */
export function queryOf(route: Partial<Route>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(toSearch(route)))
    if (v !== undefined) search.set(k, String(v));
  const text = search.toString();
  return text ? `?${text}` : "";
}

const DAY = 86_400;

/** The params every answer of a screen is asked with: its Window, or its range of days. The Focus is not one of them; each screen reads it with `focusOf`. */
export function paramsOf(route: Route, meta: Meta): Params {
  if (route.from !== undefined || route.to !== undefined) {
    return {
      from: route.from === undefined ? undefined : route.from * DAY,
      to: route.to === undefined ? undefined : (route.to + 1) * DAY - 1,
    };
  }
  return { window: windowOf(route, meta) };
}

export const FOCUSED_SCREENS: ReadonlySet<Screen> = new Set(["commits", "risk", "universe"]);

export const PERSON_SCREENS: ReadonlySet<Screen> = new Set([
  "activity",
  "commits",
  "risk",
  "universe",
]);

/** What the Activity screen asks `/api/activity` for: its Window, and the person the Focus names. */
export function activityAsked(route: Pick<Route, "person">, params: Params): Params {
  return route.person === undefined ? params : { ...params, person: route.person };
}

/** The change of address that sets the dates to the whole days from one time to another, in Unix seconds and either order, as a chart's selection gives them; null takes the dates off. */
export function datesOf(range: { from: number; to: number } | null): Partial<Route> {
  if (!range) return { from: undefined, to: undefined };
  return {
    from: Math.floor(Math.min(range.from, range.to) / DAY),
    to: Math.floor(Math.max(range.from, range.to) / DAY),
    window: undefined,
  };
}

/** What the address narrows every screen to besides time: a person and a folder (ending in "/"). */
export function focusOf(route: Pick<Route, "person" | "folder">): {
  person?: number;
  folder?: string;
} {
  const folder =
    route.folder && route.folder !== "/"
      ? route.folder.endsWith("/")
        ? route.folder
        : `${route.folder}/`
      : undefined;
  return {
    ...(route.person === undefined ? {} : { person: route.person }),
    ...(folder ? { folder } : {}),
  };
}

/** What the Risk screen asks `/api/risk` for: its Window, without a person or folder filter, and the Hotspot ranking the address names. */
export function riskAsked(route: Pick<Route, "rank">, params: Params): Params {
  return {
    window: params.window,
    from: params.from,
    to: params.to,
    rank: route.rank === "complexity" ? "complexity" : undefined,
  };
}

/** What the Risk screen asks `/api/risk` for to draw its Hotspots: every one of the folder the Focus names. */
export function hotspotsAsked(route: Route, params: Params): Params {
  const { folder } = focusOf(route);
  return {
    ...riskAsked(route, params),
    ...(folder ? { prefix: folder } : {}),
    list: "hotspots",
    top: TOP_MAX,
  };
}

/** The answer a screen needs before it can draw. */
export function primaryRequest(route: Route, params: Params): [string, Params] | null {
  switch (route.screen) {
    case "overview":
      return ["/api/landscape", params];
    case "activity":
      return route.person === undefined
        ? ["/api/days", params]
        : ["/api/activity", activityAsked(route, params)];
    case "people":
      return route.id !== undefined
        ? ["/api/person/parts", { ...params, id: route.id }]
        : ["/api/crowd", params];
    case "risk":
      return ["/api/risk", riskAsked({}, params)];
    case "releases":
      return [
        "/api/releases",
        { top: TOP_MAX, channel: "all", ...(route.family ? { family: route.family } : {}) },
      ];
    case "code": {
      const path = route.code === undefined || route.code === "/" ? "" : route.code;
      return path === "" || path.endsWith("/")
        ? ["/api/folders", params]
        : ["/api/file", { ...params, path }];
    }
    case "deps":
      return ["/api/deps", {}];
    case "vitals":
      return ["/api/vitals", {}];
    default:
      return null;
  }
}

/** The other answers a screen asks for beside its primary one, so a page can read them together and not one after the other. */
export function otherRequests(route: Route, params: Params): Asked[] {
  switch (route.screen) {
    case "activity":
      return route.person === undefined ? [[activityWeek, activityAsked(route, params)]] : [];
    case "people":
      return route.id === undefined
        ? [["/api/outline", {}]]
        : [
            [crowdNames, params],
            ["/api/land", params],
            ["/api/falls", { id: route.id }],
          ];
    case "risk":
      return [
        ["/api/falls", {}],
        ["/api/land", params],
        ["/api/risk", hotspotsAsked(route, params)],
      ];
    case "vitals":
      return [
        ["/api/signs", {}],
        ["/api/signals", {}],
        ["/api/responses", {}],
      ];
    default:
      return [];
  }
}

/** What the Files screen asks `/api/folder` for: the facts of the root and of each folder its address opens, from the outermost in, so the tree is drawn once with them. */
export function folderRequests(
  route: Route,
  params: Params,
  reader: number | null,
): [string, Params][] {
  const path = route.code === undefined || route.code === "/" ? "" : route.code.replace(/^\/+/, "");
  if (route.screen !== "code" || (path !== "" && !path.endsWith("/"))) return [];
  const parts = path.split("/").slice(0, -1);
  return ["", ...parts.map((_, i) => `${parts.slice(0, i + 1).join("/")}/`)].map((folder) => [
    "/api/folder",
    { ...params, path: folder, ...(reader === null ? {} : { id: reader }) },
  ]);
}

export type Search = Partial<Route>;

/** A route as the address's query holds it, without the default screen. */
export function toSearch(input: Record<string, unknown>): Search {
  const { screen, ...rest } = toRoute(input);
  return screen === "overview" ? rest : { screen, ...rest };
}
