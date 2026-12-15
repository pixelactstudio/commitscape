import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import { GitContext } from "../git/source";
import { LoginsContext } from "../help";
import { GIT_SCREENS, type Go, type Route } from "../route";
import { person, routeTo, type Target } from "../to";

export type Links = { route: Route; go: Go; link: (route: Route) => string };

/** How a Report links to its own entities: the route on view, how to go, and the address of a route. */
export const LinkContext = createContext<Links | null>(null);

/** Going to a target and its address, from the route on view; both null outside a Report. */
export function useTo(): {
  go: (target: Target) => void;
  href: (target: Target) => string | undefined;
} {
  const links = useContext(LinkContext);
  return {
    go: (target) => links?.go(routeTo(links.route, target)),
    href: (target) => (links ? links.link(routeTo(links.route, target)) : undefined),
  };
}

const plain = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** A link to an entity of the Report: an address for a new tab, and a plain click that goes there in place; plain text where the Report has no such screen. */
export function EntityLink({
  to,
  className = "no-underline hover:underline",
  title,
  children,
}: {
  to: Target;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const links = useContext(LinkContext);
  const git = useContext(GitContext);
  if (!links || (!git && to.screen !== undefined && GIT_SCREENS.includes(to.screen)))
    return (
      <span className={className} title={title}>
        {children}
      </span>
    );
  const route = routeTo(links.route, to);
  return (
    <a
      href={links.link(route)}
      title={title}
      className={className}
      onClick={(e) => {
        if (!plain(e)) return;
        e.preventDefault();
        links.go(route);
      }}
    >
      {children}
    </a>
  );
}

/** The person of this Report a GitHub login is, or null when the Report has no one with it. */
export function useLoginPerson(login: string | null | undefined): number | null {
  const logins = useContext(LoginsContext);
  if (!login) return null;
  const wanted = login.toLowerCase();
  for (const [id, l] of logins) if (l.toLowerCase() === wanted) return id;
  return null;
}

/** A name that opens the person on the People screen: by their id, or by a GitHub login the Report knows; plain text otherwise. */
export function PersonLink({
  id,
  login,
  className,
  children,
}: {
  id?: number | null;
  login?: string | null;
  className?: string;
  children: ReactNode;
}) {
  const byLogin = useLoginPerson((id ?? null) === null ? login : null);
  const found = id ?? byLogin;
  if (found === null) return <span className={className}>{children}</span>;
  return (
    <EntityLink to={person(found)} className={`no-underline hover:underline ${className ?? ""}`}>
      {children}
    </EntityLink>
  );
}
