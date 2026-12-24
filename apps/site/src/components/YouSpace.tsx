import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext, useRouterState } from "@tanstack/react-router";
import { Home01, User01 } from "@untitledui/icons";
import {
  Allowance,
  Avatar,
  Frame,
  PageBar,
  useSiteParts,
  type FrameNav,
  type NavGroup,
} from "@commitscape/ui/ds";
import { allowanceQuery, dashboardQuery, myOrgsQuery } from "#/lib/queries";
import { useHydrated } from "#/lib/hydrated";
import { SignInAgain, useTokenLost } from "#/components/SignInAgain";

function clock(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Your GitHub allowance this hour, asked in the browser, and whether GitHub still takes your sign-in. */
export function useAllowance() {
  const { user } = useRouteContext({ from: "__root__" });
  const signedIn = !!user;
  const hydrated = useHydrated();
  const { data } = useQuery({ ...dashboardQuery(), enabled: signedIn });
  const { data: live } = useQuery({ ...allowanceQuery(), enabled: signedIn });
  const lostHere = useTokenLost();
  const core = hydrated ? live?.core : undefined;
  return {
    remaining: core?.remaining,
    limit: core?.limit,
    resets: core ? clock(core.reset) : undefined,
    lost: signedIn && hydrated && (lostHere || data?.reason === "token_lost"),
  };
}

/** A person's or an organisation's page in the frame: your pages or theirs in the sidebar, and the sheet with the page's name, the Window and the actions. */
export function YouSpace({
  title,
  window,
  actions,
  children,
  organisation,
  looking,
  phoneActions,
  crumb,
}: {
  title: ReactNode;
  window?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  organisation?: string;
  /** The person whose page this is, when it is not yours: named in the sidebar. */
  looking?: { login: string; name: string };
  phoneActions?: boolean;
  crumb?: { page: string; href: string };
  /** Kept so the pages that pass it still compile: every page now fills the sheet. */
  wide?: boolean;
}) {
  const { user } = useRouteContext({ from: "__root__" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const site = useSiteParts();
  const signedIn = !!user;
  const { data: orgs } = useQuery({ ...myOrgsQuery(), enabled: signedIn });
  const allowance = useAllowance();
  const { lost } = allowance;
  const login = user?.login ?? null;
  const name = user?.name ?? login ?? "You";
  const groups: readonly NavGroup[] = organisation
    ? [
        {
          items: [
            {
              id: "organisation",
              label: "Overview",
              icon: Home01,
              href: `/org/${organisation}`,
              current: path === `/org/${organisation}`,
            },
          ],
        },
      ]
    : looking
      ? [
          {
            label: "Looking at",
            items: [
              {
                id: "looking",
                label: looking.name,
                icon: User01,
                lead: <Avatar login={looking.login} name={looking.name} size={20} />,
                href: `/u/${looking.login}`,
                current: true,
              },
            ],
          },
          ...site.others,
        ]
      : site.others;
  const current = groups.flatMap((g) => g.items).find((entry) => entry.current);
  const nav: FrameNav = {
    ...site,
    groups,
    others: organisation ? site.others : [],
    switcher: organisation
      ? {
          kind: "organisation",
          name: organisation,
          choices: (orgs && "orgs" in orgs ? orgs.orgs : []).map((o) => ({
            id: o.login,
            owner: "Organisation",
            name: o.login,
            href: `/org/${o.login}`,
            current: o.login === organisation,
          })),
          all: site.all,
        }
      : signedIn
        ? {
            kind: "you",
            name,
            login,
            choices: site.choices,
            add: site.add,
            all: site.all,
            onUnpin: site.onUnpin,
          }
        : null,
    extra: !lost && allowance.remaining === 0 ? <Allowance {...allowance} /> : undefined,
    place: organisation ?? looking?.name ?? name,
    page: looking
      ? "Profile"
      : typeof title === "string" && !organisation
        ? title
        : (current?.label ?? "Overview"),
    lead: looking && <Avatar login={looking.login} name={looking.name} size={32} />,
  };
  return (
    <Frame nav={nav}>
      <PageBar
        title={title}
        phoneActions={phoneActions}
        crumb={crumb ?? (site.back ? { page: site.back, href: `/gh/${site.back}` } : undefined)}
        actions={
          (window || actions) && (
            <>
              {window}
              {actions}
            </>
          )
        }
      />
      <div className="flex w-full min-w-0 flex-1 flex-col">
        {lost && <SignInAgain />}
        {children}
      </div>
    </Frame>
  );
}
