import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMatches, useRouteContext, useRouterState } from "@tanstack/react-router";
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
import { TipLayer } from "@commitscape/ui";
import {
  Frame as PageFrame,
  openKeys,
  RepositoryTile,
  SitePartsContext,
  useSiteParts,
  type AccountModel,
  type FrameNav,
  type NavGroup,
  type SiteParts,
  type SwitcherChoice,
} from "@commitscape/ui/ds";
import { SearchSourceContext, type SearchSource } from "@commitscape/ui/search";
import { Footer } from "#/components/Footer";
import { PinSeventh } from "#/components/PinSeventh";
import { Search } from "#/components/Search";
import { signIn, signOut } from "#/lib/auth-client";
import { usePin } from "#/lib/pins";
import { dashboardQuery, myOrgsQuery } from "#/lib/queries";
import { useWaiting } from "#/lib/waiting";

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
  const kind = useFrameKind();
  const { user } = useRouteContext({ from: "__root__" });
  const searchable = !!user || source !== null;
  const parts = useParts(searchable ? openSearch : undefined);
  return (
    <SearchContext value={openSearch}>
      <SearchSourceContext value={setSource}>
        <SitePartsContext value={parts}>
          <TipLayer>
            <div data-frame={kind} className="contents">
              <a href="#main" className="skip-link">
                Skip to the page
              </a>
              <Progress />
              {kind === "bare" ? (
                <main id="main" tabIndex={-1} className="min-h-dvh outline-none">
                  {children}
                </main>
              ) : kind === "page" ? (
                <Plain parts={parts}>{children}</Plain>
              ) : (
                children
              )}
              {searching && searchable && <Search onClose={closeSearch} source={source} />}
              <PinSeventh />
            </div>
          </TipLayer>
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

/** Stands a route's loading or failed page in the frame, where the route would have drawn its own. */
export function InFrame({ children }: { children: ReactNode }) {
  const kind = useFrameKind();
  const nav = usePlainNav(useSiteParts());
  if (kind !== "workspace" && kind !== "you") return children;
  return <PageFrame nav={nav}>{children}</PageFrame>;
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

function Progress() {
  const loading = useRouterState({ select: (s) => s.isLoading || s.status === "pending" });
  return <div aria-hidden className={`nav-progress ${loading ? "nav-progress-on" : ""}`} />;
}

function useParts(onSearch: (() => void) | undefined): SiteParts {
  const { user, public: settings } = useRouteContext({ from: "__root__" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const signedIn = !!user;
  const { data } = useQuery({ ...dashboardQuery(), enabled: signedIn });
  const { data: orgs } = useQuery({ ...myOrgsQuery(), enabled: signedIn });
  const pin = usePin();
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
  const choices: SwitcherChoice[] = recent.map((r) => ({
    id: r.id,
    owner: r.owner,
    name: r.name,
    href: `/gh/${r.owner}/${r.name}`,
    pinned: r.pinned,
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
  const pinned = recent.filter((r) => r.pinned);
  const organisations = orgs && "orgs" in orgs ? orgs.orgs.slice(0, 6) : [];
  const others: NavGroup[] = [
    you,
    ...(pinned.length > 0
      ? [
          {
            label: "Pinned",
            items: pinned.map((r) => ({
              id: `pinned:${r.id}`,
              label: `${r.owner}/${r.name}`,
              icon: Grid01,
              lead: <RepositoryTile weeks={[]} size={18} />,
              href: `/gh/${r.owner}/${r.name}`,
              current: on(`/gh/${r.owner}/${r.name}`, false),
            })),
          },
        ]
      : []),
    ...(organisations.length > 0
      ? [
          {
            label: "Organisations",
            items: organisations.map((o) => ({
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
            onSelect: () => void signOut().then(() => globalThis.location.assign("/sign-in")),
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
    add,
    all: signedIn ? { label: "All repositories", href: "/repositories" } : undefined,
    onUnpin: (choice) => pin.mutate({ owner: choice.owner, name: choice.name, pinned: false }),
  };
}
