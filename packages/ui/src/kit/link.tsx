import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { Go, Route } from "../route";
import { routeTo, type Target } from "../to";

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

/** A link to an entity of the Report: an address for a new tab, and a plain click that goes there in place. */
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
  if (!links)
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
