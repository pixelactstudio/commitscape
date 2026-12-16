import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext, useRouterState } from "@tanstack/react-router";
import {
  Building2,
  FileCheck2,
  GalleryHorizontalEnd,
  House,
  LibraryBig,
  LogOut,
  Plus,
  Settings,
  Swords,
  UserRound,
} from "lucide-react";
import {
  AccountRow,
  Allowance,
  Nav,
  NavItem,
  NavRepo,
  Panel,
  SearchField,
  Space,
  TopBar,
  type NavGroupSpec,
} from "@commitscape/ui/shell";
import { usePin } from "#/lib/pins";
import { allowanceQuery, dashboardQuery, myOrgsQuery } from "#/lib/queries";
import { signOut } from "#/lib/auth-client";
import { useOpenSearch } from "#/components/Frame";
import { useHydrated } from "#/lib/hydrated";
import { SignInAgain, useTokenLost } from "#/components/SignInAgain";

function clock(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The viewer's own space: their places, their repositories and organisations, and the GitHub allowance, beside the main area with its top bar. */
export function YouSpace({
  title,
  window,
  actions,
  children,
  wide = false,
}: {
  title: ReactNode;
  window?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const { user } = useRouteContext({ from: "__root__" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const openSearch = useOpenSearch();
  const signedIn = !!user;
  const hydrated = useHydrated();
  const { data } = useQuery({ ...dashboardQuery(), enabled: signedIn });
  const { data: orgs } = useQuery({ ...myOrgsQuery(), enabled: signedIn });
  const { data: live } = useQuery({ ...allowanceQuery(), enabled: signedIn });
  const login = user?.login ?? null;
  const lostHere = useTokenLost();
  const lost = signedIn && hydrated && (lostHere || data?.reason === "token_lost");
  const me = login ? `/u/${login}` : null;
  const on = (href: string, exact = true) =>
    exact ? path === href : path === href || path.startsWith(`${href}/`);
  const groups: NavGroupSpec[] = [
    {
      items: [
        { id: "home", icon: House, label: "Home", href: "/dashboard", on: on("/dashboard") },
        ...(me
          ? [
              { id: "profile", icon: UserRound, label: "Profile", href: me, on: on(me) },
              {
                id: "work",
                icon: FileCheck2,
                label: "Proof of Work",
                href: `${me}/work`,
                on: on(`${me}/work`, false),
              },
            ]
          : []),
      ],
    },
    {
      label: "To share",
      items: [
        ...(me
          ? [
              {
                id: "cards",
                icon: GalleryHorizontalEnd,
                label: "Cards",
                href: `${me}/cards`,
                on: on(`${me}/cards`),
              },
            ]
          : []),
        { id: "versus", icon: Swords, label: "Versus", href: "/vs", on: on("/vs", false) },
      ],
    },
  ];
  const pin = usePin();
  const all = hydrated ? (data?.repositories ?? []) : [];
  const repos = all.filter((r) => r.pinned);
  const orgList = hydrated && orgs && "orgs" in orgs ? orgs.orgs : [];
  const allowance = hydrated ? (live ?? data?.allowance)?.core : undefined;
  const installed = (data?.accounts.length ?? 0) > 0;
  const panel = (close?: () => void) => (
    <Panel
      label="Your places"
      search={
        signedIn ? (
          <SearchField
            onOpen={() => {
              close?.();
              openSearch();
            }}
          />
        ) : undefined
      }
      nav={
        <div className="flex flex-col gap-3.5">
          <Nav label="You" groups={groups} onPick={close} />
          {signedIn && hydrated && data && (
            <div className="flex flex-col gap-px">
              <span className="px-2 pb-[5px] text-[11.5px] leading-4 font-medium text-ink-3">
                Repositories
              </span>
              {repos.map((r) => (
                <NavRepo
                  key={r.id}
                  owner={r.owner}
                  name={r.name}
                  href={`/gh/${r.owner}/${r.name}`}
                  on={on(`/gh/${r.owner}/${r.name}`, false)}
                  progress={r.report === "building" ? (r.progress ?? 0) : null}
                  locked={r.private}
                  onUnpin={() => pin.mutate({ owner: r.owner, name: r.name, pinned: false })}
                />
              ))}
              {installed || !data.install ? (
                <NavItem
                  id="repositories"
                  icon={LibraryBig}
                  label="All repositories"
                  href="/repositories"
                  on={on("/repositories")}
                  count={all.length}
                  onClick={close}
                />
              ) : (
                <NavItem id="add" icon={Plus} label="Add repositories" href={data.install} />
              )}
            </div>
          )}
          {orgList.length > 0 && (
            <Nav
              label="Organisations"
              onPick={close}
              groups={[
                {
                  label: "Organisations",
                  items: orgList.slice(0, 6).map((o) => ({
                    id: o.login,
                    icon: Building2,
                    label: o.login,
                    href: `/org/${o.login}`,
                    on: on(`/org/${o.login}`),
                  })),
                },
              ]}
            />
          )}
        </div>
      }
      foot={
        signedIn ? (
          <>
            <Allowance
              remaining={allowance?.remaining}
              limit={allowance?.limit}
              resets={allowance ? clock(allowance.reset) : undefined}
              lost={lost}
            />
            <span aria-hidden className="h-px bg-rule" />
            <AccountRow
              login={login}
              name={user?.name ?? login ?? "You"}
              items={[
                { id: "profile", label: "Profile", icon: UserRound, href: me ?? undefined },
                { id: "settings", label: "Settings", icon: Settings, href: "/me" },
                {
                  id: "sign-out",
                  label: "Sign out",
                  icon: LogOut,
                  onSelect: () => void signOut().then(() => globalThis.location.assign("/sign-in")),
                },
              ]}
            />
          </>
        ) : undefined
      }
    />
  );
  return (
    <Space
      panel={panel}
      top={(openMenu) => (
        <TopBar title={title} window={window} actions={actions} onMenu={openMenu} />
      )}
      wide={wide}
    >
      {lost && <SignInAgain />}
      {children}
    </Space>
  );
}

