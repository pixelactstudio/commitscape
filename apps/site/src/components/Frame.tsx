import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMatches, useRouteContext, useRouterState } from "@tanstack/react-router";
import { CircleHelp, Settings, SquareTerminal } from "lucide-react";
import { TipLayer } from "@commitscape/ui";
import { Rail, type RailTileSpec } from "@commitscape/ui/shell";
import { dashboardQuery } from "#/lib/queries";
import { useHydrated } from "#/lib/hydrated";
import { Footer } from "#/components/Footer";
import { SearchPalette } from "#/components/SearchPalette";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    frame?: FrameKind;
  }
}

export type FrameKind = "page" | "bare" | "workspace" | "you";

function useFrameKind(): FrameKind {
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

/** Every page's frame: beside the rail for the signed-in spaces (a Report, You), or a plain page with the footer. */
export function Frame({ children }: { children: ReactNode }) {
  const [searching, setSearching] = useState(false);
  const open = useCallback((o: boolean) => setSearching(o), []);
  const openSearch = useCallback(() => setSearching(true), []);
  const kind = useFrameKind();
  const { user } = useRouteContext({ from: "__root__" });
  const signedIn = !!user;
  return (
    <SearchContext value={openSearch}>
      <TipLayer>
        <div data-frame={kind} className="contents">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <Progress />
          {kind === "page" || kind === "bare" ? (
            <>
              <main id="main" tabIndex={-1} className="min-h-dvh outline-none">
                {children}
              </main>
              {kind === "page" && <Footer />}
            </>
          ) : (
            <div className="flex min-h-dvh bg-canvas">
              <SiteRail />
              {children}
            </div>
          )}
          {signedIn && <SearchPalette isOpen={searching} onOpenChange={open} />}
        </div>
      </TipLayer>
    </SearchContext>
  );
}

function Progress() {
  const loading = useRouterState({ select: (s) => s.isLoading || s.status === "pending" });
  return <div aria-hidden className={`nav-progress ${loading ? "nav-progress-on" : ""}`} />;
}

function monogram(name: string): string {
  const words = name.split(/[-_.\s]+/).filter(Boolean);
  const two = words.length > 1 ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}` : name.slice(0, 2);
  return (two[0]?.toUpperCase() ?? "") + (two[1]?.toLowerCase() ?? "");
}

function SiteRail() {
  const { user } = useRouteContext({ from: "__root__" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const hydrated = useHydrated();
  const { data } = useQuery({ ...dashboardQuery(), enabled: !!user });
  const current = path.match(/^\/gh\/([^/]+)\/([^/]+)/);
  const here = current ? `${current[1]}/${current[2]}`.toLowerCase() : null;
  const listed = (hydrated ? (data?.repositories ?? []) : [])
    .filter((r) => r.builtAt !== null || r.building)
    .slice(0, 8);
  const tiles: RailTileSpec[] = listed.map((r) => ({
    id: r.id,
    label: `${r.owner}/${r.name}`,
    mono: monogram(r.name),
    href: `/gh/${r.owner}/${r.name}`,
    on: r.id === here,
    progress: r.building ? 50 : null,
  }));
  if (here && current && !tiles.some((t) => t.on))
    tiles.unshift({
      id: here,
      label: `${current[1]}/${current[2]}`,
      mono: monogram(current[2] ?? ""),
      href: `/gh/${current[1]}/${current[2]}`,
      on: true,
    });
  const login = user?.login ?? null;
  const name = user?.name ?? login ?? "You";
  const youOn = !here && !path.startsWith("/s/");
  return (
    <Rail
      home={user ? "/dashboard" : "/"}
      you={user ? { login, name, href: "/dashboard", on: youOn } : null}
      tiles={tiles}
      add={
        user
          ? {
              href: (hydrated ? data?.install : null) ?? "/me#repositories",
              label: "Add a repository",
            }
          : undefined
      }
      buttons={[
        { icon: SquareTerminal, label: "The command line", href: "/me#command-line" },
        {
          icon: CircleHelp,
          label: "Help: what the numbers mean, and every key (?)",
          onClick: () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" })),
        },
        { icon: Settings, label: "Settings", href: "/me" },
      ]}
    />
  );
}
