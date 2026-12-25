import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMatches, useRouteContext, useRouterState, useSearch } from "@tanstack/react-router";
import {
  Building07,
  FileCheck02,
  Grid01,
  HelpCircle,
  HomeLine,
  Image01,
  LogOut01,
  Scales01,
  Settings01,
  Terminal,
  User01,
} from "@untitledui/icons";
import {
  ArrivingContext,
  Frame as PageFrame,
  ReadingContext,
  openKeys,
  PageBar,
  useWaitSign,
  RepositoryTile,
  SitePartsContext,
  useSiteParts,
  type AccountModel,
  type FrameNav,
  type NavGroup,
  type SiteParts,
  type SwitcherChoice,
} from "@commitscape/ui/ds";
import {
  later,
  queryOf,
  screensOf,
  toRoute,
  Workspace,
  type WorkspaceSlots,
} from "@commitscape/ui";
import { weeksOfDays } from "@commitscape/ui/places";
import { SearchSourceContext, type SearchSource } from "@commitscape/ui/search";
import { Footer } from "#/components/Footer";
import { PinSeventh } from "#/components/PinSeventh";
import type { SearchProps } from "#/components/Search";
import { signIn, signOut } from "#/lib/auth-client";
import { usePlaced } from "#/lib/hydrated";
import { afterIdle } from "#/lib/idle";
import { usePin } from "#/lib/pins";
import { wayBack } from "#/lib/way-back";
import { dashboardQuery, myOrgsQuery, myRepositoriesQuery } from "#/lib/queries";
import { useWaiting } from "#/lib/waiting";

const REPOSITORIES_SHOWN = 6;

const Search = later<SearchProps>(() => import("#/components/Search").then((m) => m.Search));

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    frame?: FrameKind;
  }
}

export type FrameKind = "page" | "bare" | "workspace" | "you";

/** Which frame the page on show takes, as its route says. */
export function useFrameKind(): FrameKind {
  return useMatches({
    select: (matches) =>
      matches.reduce<FrameKind>((kind, m) => m.staticData?.frame ?? kind, "page"),
  });
}

const SearchContext = createContext<() => void>(() => {});

/** Opens the Site-wide search from anywhere inside the frame. */
export function useOpenSearch(): () => void {
  return useContext(SearchContext);
}

/** What every page's frame shares, and the frame itself for the plain pages; a Report and the person pages draw their own with these parts. */
export function Frame({ children }: { children: ReactNode }) {
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  const closeSearch = useCallback(() => setSearching(false), []);
  const [source, setSource] = useState<SearchSource | null>(null);
  useEffect(() => {
    const here = () => afterIdle(() => void Search.load().catch(() => undefined));
    const once = { once: true, passive: true } as const;
    window.addEventListener("pointermove", here, once);
    return () => window.removeEventListener("pointermove", here);
  }, []);
  const kind = useFrameKind();
  const { user } = useRouteContext({ from: "__root__" });
  const searchable = !!user || source !== null;
  const parts = useParts(searchable ? openSearch : undefined);
  const { moving, elsewhere } = useNavigating();
  const [reading, setReading] = useState(false);
  const line = useWaitSign(moving || reading, 120, 250);
  return (
    <SearchContext value={openSearch}>
      <SearchSourceContext value={setSource}>
        <SitePartsContext value={parts}>
          <ReadingContext value={setReading}>
            <ArrivingContext value={elsewhere}>
              <div data-frame={kind} className="contents">
                <a href="#main" className="skip-link">
                  Skip to the page
                </a>
                <Progress on={line} />
                {kind === "bare" ? (
                  <main id="main" tabIndex={-1} className="min-h-dvh outline-none">
                    {children}
                  </main>
                ) : kind === "page" ? (
                  <Plain parts={parts}>{children}</Plain>
                ) : (
                  children
                )}
                {searching && searchable && (
                  <Suspense fallback={null}>
                    <Search onClose={closeSearch} source={source} />
                  </Suspense>
                )}
                <PinSeventh />
              </div>
            </ArrivingContext>
          </ReadingContext>
        </SitePartsContext>
      </SearchSourceContext>
    </SearchContext>
  );
}

function usePlainNav(parts: SiteParts): FrameNav {
  const { user } = useRouteContext({ from: "__root__" });
  return {
    ...parts,
    groups: parts.others,
    others: [],
    place: user?.name ?? "commitscape",
    page: "Everything else",
  };
}

function RepositoryFrame({
  owner,
  repo,
  children,
}: {
  owner: string;
  repo: string;
  children: ReactNode;
}) {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const slots: WorkspaceSlots = {
    label: `${owner}/${repo}`,
    owner,
    name: repo,
    link: (r) => `/gh/${owner}/${repo}${queryOf(r)}`,
  };
  return (
    <Workspace slots={slots} route={toRoute(search)} screens={screensOf(true)}>
      {children}
    </Workspace>
  );
}

/** Stands a route's loading or failed page in the frame, where the route would have drawn its own: a repository's with its own sidebar. */
export function InFrame({ children, title }: { children: ReactNode; title?: ReactNode }) {
  const kind = useFrameKind();
  const nav = usePlainNav(useSiteParts());
  const repository = useMatches({
    select: (matches) => {
      const m = matches.find((x) => x.routeId === "/gh/$owner/$repo");
      const p = m?.params as { owner?: string; repo?: string } | undefined;
      return p?.owner && p.repo ? `${p.owner}/${p.repo}` : null;
    },
  });
  if (kind !== "workspace" && kind !== "you") return children;
  if (repository) {
    const [owner = "", repo = ""] = repository.split("/");
    return (
      <RepositoryFrame owner={owner} repo={repo}>
        {children}
      </RepositoryFrame>
    );
  }
  return (
    <PageFrame nav={nav}>
      {kind === "you" && (
        <PageBar
          title={
            title ?? <span aria-hidden className="block h-3.5 w-28 rounded-[3px] bg-data-track" />
          }
        />
      )}
      {children}
    </PageFrame>
  );
}

function Plain({ parts, children }: { parts: SiteParts; children: ReactNode }) {
  const nav = usePlainNav(parts);
  return (
    <PageFrame nav={nav}>
      <div className="flex-1">{children}</div>
      <Footer />
    </PageFrame>
  );
}

function useNavigating(): { moving: boolean; elsewhere: boolean } {
  const moving = useRouterState({
    select: (s) =>
      s.isLoading ||
      s.status === "pending" ||
      (s.resolvedLocation !== undefined && s.location.href !== s.resolvedLocation.href),
  });
  const elsewhere = useRouterState({
    select: (s) =>
      s.resolvedLocation !== undefined && s.location.pathname !== s.resolvedLocation.pathname,
  });
  return { moving, elsewhere };
}

function Progress({ on }: { on: boolean }) {
  return <div aria-hidden className={`nav-progress ${on ? "nav-progress-on" : ""}`} />;
}

function useParts(onSearch: (() => void) | undefined): SiteParts {
  const { user, public: settings } = useRouteContext({ from: "__root__" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const signedIn = !!user;
  const placed = usePlaced();
  const dashboard = useQuery({ ...dashboardQuery(), enabled: signedIn });
  const belong = useQuery({ ...myOrgsQuery(), enabled: signedIn });
  const tiles = useQuery({ ...myRepositoriesQuery(), enabled: signedIn });
  const data = placed ? dashboard.data : undefined;
  const orgs = placed ? belong.data : undefined;
  const list = placed ? tiles.data : undefined;
  const pin = usePin();
  const queries = useQueryClient();
  const back = wayBack(path);
  const login = user?.login ?? null;
  const me = login ? `/u/${login}` : null;
  const waiting = useWaiting(login);
  const on = (href: string, exact = true) =>
    exact ? path === href : path === href || path.startsWith(`${href}/`);

  const repositories = data?.repositories ?? [];
  const recent = repositories
    .filter((r) => r.pinned || r.builtAt !== null || r.building)
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (b.viewedAt ?? b.builtAt ?? 0) - (a.viewedAt ?? a.builtAt ?? 0),
    );
  const hills = new Map(
    (list?.repositories ?? []).map((r) => [r.id, r.days ? weeksOfDays(r.days) : null] as const),
  );
  const choices: SwitcherChoice[] = recent.map((r) => ({
    id: r.id,
    owner: r.owner,
    name: r.name,
    href: `/gh/${r.owner}/${r.name}`,
    pinned: r.pinned,
    weeks: hills.get(r.id),
  }));
  const add = signedIn ? { label: "Add a repository", href: "/repositories?add=true" } : undefined;

  const you: NavGroup = {
    label: "You",
    items: [
      ...(me
        ? [
            { id: "profile", label: "Profile", icon: User01, href: me, current: on(me) },
            {
              id: "work",
              label: "Proof of work",
              icon: FileCheck02,
              href: `${me}/work`,
              current: on(`${me}/work`, false),
            },
            {
              id: "cards",
              label: "Cards",
              icon: Image01,
              href: `${me}/cards`,
              current: on(`${me}/cards`),
            },
          ]
        : []),
      { id: "versus", label: "Versus", icon: Scales01, href: "/vs", current: on("/vs", false) },
    ],
  };
  const organisations = orgs && "orgs" in orgs ? orgs.orgs : [];
  const [backOwner = "", backName = ""] = back?.split("/") ?? [];
  const listed = recent.map((r) => ({
    id: r.id,
    owner: r.owner,
    name: r.name,
    weeks: hills.get(r.id),
  }));
  const before = back ? back.toLowerCase() : null;
  const ordered = before
    ? [
        listed.find((r) => r.id === before) ?? {
          id: before,
          owner: backOwner,
          name: backName,
          weeks: undefined,
        },
        ...listed.filter((r) => r.id !== before),
      ]
    : listed;
  const shown = ordered.slice(0, REPOSITORIES_SHOWN);
  const named = (name: string) => shown.filter((r) => r.name === name).length > 1;
  const others: NavGroup[] = [
    you,
    ...(shown.length > 0
      ? [
          {
            label: "Your repositories",
            items: [
              ...shown.map((r) => ({
                id: `repo:${r.id}`,
                label: named(r.name) ? `${r.owner}/${r.name}` : r.name,
                icon: Grid01,
                lead: <RepositoryTile weeks={r.weeks === undefined ? [] : r.weeks} size={18} />,
                href: `/gh/${r.owner}/${r.name}`,
                current: path.toLowerCase().startsWith(`/gh/${r.id}`),
              })),
              ...(repositories.length > shown.length
                ? [
                    {
                      id: "all-repositories",
                      label: `All ${repositories.length}`,
                      icon: Grid01,
                      href: "/repositories",
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
    ...(organisations.length > 0
      ? [
          {
            label: "Organisations",
            items: organisations.slice(0, 6).map((o) => ({
              id: `org:${o.login}`,
              label: o.login,
              icon: Building07,
              href: `/org/${o.login}`,
              current: on(`/org/${o.login}`),
            })),
          },
        ]
      : []),
  ];

  const account: AccountModel | null = user
    ? {
        name: user.name ?? login ?? "You",
        login,
        items: [
          ...(me ? [{ id: "profile", label: "Profile", icon: User01, href: me }] : []),
          { id: "settings", label: "Settings", icon: Settings01, href: "/me" },
          { id: "cli", label: "The command line", icon: Terminal, href: "/me#command-line" },
          { id: "keys", label: "Keys", icon: HelpCircle, onSelect: openKeys },
          {
            id: "sign-out",
            label: "Sign out",
            icon: LogOut01,
            onSelect: () =>
              void signOut(queries).then(() => globalThis.location.assign("/sign-in")),
          },
        ],
      }
    : null;

  return {
    home: user ? "/dashboard" : "/",
    onSearch,
    top: user
      ? [
          {
            id: "home",
            label: "Home",
            icon: HomeLine,
            href: "/dashboard",
            current: on("/dashboard"),
            count: waiting || null,
          },
          {
            id: "repositories",
            label: "Repositories",
            icon: Grid01,
            href: "/repositories",
            current: on("/repositories"),
            count: data ? repositories.length : null,
          },
        ]
      : [],
    account,
    visitor: user
      ? null
      : {
          whatIsThis: settings?.PUBLIC_LANDING_URL ?? "/",
          onSignIn: () => void signIn(path),
        },
    homeEntry: user ? { href: "/dashboard", current: on("/dashboard"), waiting } : null,
    others,
    choices,
    organisations: organisations.map((o) => ({
      id: o.login,
      name: o.login,
      href: `/org/${o.login}`,
      current: on(`/org/${o.login}`),
    })),
    back,
    add,
    all: signedIn ? { label: "All repositories", href: "/repositories" } : undefined,
    onUnpin: (choice) => pin.mutate({ owner: choice.owner, name: choice.name, pinned: false }),
  };
}
