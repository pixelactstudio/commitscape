import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { DataSource } from "@commitscape/data";
import type { Icon } from "../ds/Button";
import type { GitSource } from "../git/source";
import { GIT_SCREENS, TITLES, type Route, type Screen } from "../route";
import { routeTo } from "../to";
import { reportHref } from "./href";
import type { SearchKindId } from "./model";
import type { SearchSource } from "./source";
import type { Ask, Indexed } from "./found";

/** What the one Search finds in the Report on screen: its pages, files, folders, people, pull requests, issues, commits, releases, branches and packages. */
export function useReportSearch({
  data,
  git,
  route,
  go,
  window,
  owner,
  name,
  screens,
  icons,
  logins,
  viewer,
}: {
  data: DataSource;
  git: GitSource | null;
  route: Route;
  go: (change: Partial<Route>) => void;
  window: string;
  owner: string;
  name: string;
  screens: readonly Screen[];
  icons: Record<Screen, Icon>;
  logins: ReadonlyMap<number, string>;
  viewer: string | null | undefined;
}): SearchSource {
  const client = useQueryClient();
  const now = useRef({ route, go });
  useLayoutEffect(() => {
    now.current = { route, go };
  });
  const me = useMemo(() => {
    const login = viewer?.toLowerCase();
    return login ? [...logins].find(([, l]) => l.toLowerCase() === login)?.[0] : undefined;
  }, [logins, viewer]);
  const cache = useRef<Promise<Indexed[]> | null>(null);
  useEffect(() => {
    cache.current = null;
  }, [data, git, window, me]);
  return useMemo(() => {
    const ask: Ask = {
      data,
      git,
      client,
      window,
      me,
      repo: { owner, name },
      screens,
      icons,
      open: (target) => now.current.go(routeTo(now.current.route, target)),
    };
    const kinds: SearchKindId[] = [
      "file",
      ...(git ? (["pull"] as const) : []),
      "person",
      ...(git ? (["branch"] as const) : []),
      "release",
      "commit",
      "package",
      ...(git?.issues ? (["issue"] as const) : []),
      "page",
    ];
    return {
      key: `${data.id}|${window}`,
      repo: ask.repo,
      kinds,
      pages: screens
        .filter((s) => git || !GIT_SCREENS.includes(s))
        .map((s) => ({
          id: `page:${owner}/${name}:${s}`,
          kind: "page" as const,
          title: TITLES[s],
          detail: name,
          word: "Page",
          icon: icons[s],
          near: true,
          href: reportHref(`${owner}/${name}`, { screen: s }),
          run: () => ask.open({ screen: s, id: undefined, file: undefined }),
        })),
      find: async (q, kind) => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) return [];
        const { asked, index } = await import("./found");
        cache.current ??= index(ask);
        const [named, others] = await Promise.all([
          cache.current.catch(() => {
            cache.current = null;
            return [] as Indexed[];
          }),
          asked(ask, q, kind),
        ]);
        return [
          ...named.filter(
            (h) => (!kind || h.kind === kind) && words.every((w) => h.words.includes(w)),
          ),
          ...others,
        ];
      },
    };
  }, [data, git, client, window, me, owner, name, screens, icons]);
}
