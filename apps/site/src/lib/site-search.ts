import { useMemo } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import type { SiteHit, SiteSearch } from "@commitscape/ui/shell";
import { dashboardQuery, profileQuery } from "#/lib/queries";
import { useLookupSource, type Item } from "#/lib/lookup";

const YOURS_SHOWN = 5;

function hitOf(i: Item): SiteHit {
  const a = i.auxiliaryData;
  return {
    id: i.id,
    group: a?.group ?? "Results",
    label: i.label,
    href: a?.to ?? "/",
    hint: a?.hint,
    face: a?.face,
    kind: a?.icon ?? "search",
  };
}

type Yours = { owner: string; name: string; hint: string; rank: number };

async function yours(client: QueryClient, me: string | null, query: string): Promise<SiteHit[]> {
  const listed = client.getQueryData(dashboardQuery().queryKey)?.repositories ?? [];
  const profile = me ? await client.ensureQueryData(profileQuery(me)).catch(() => null) : null;
  const all = new Map<string, Yours>();
  for (const r of listed)
    all.set(r.id, {
      owner: r.owner,
      name: r.name,
      hint: r.pinned
        ? "Pinned"
        : r.report === "built"
          ? "Report built"
          : r.report === "none"
            ? "No Report yet"
            : "Building",
      rank: (r.pinned ? 4e9 : 2e9) + (r.viewedAt ?? r.builtAt ?? 0) / 10,
    });
  for (const r of profile?.repositories ?? []) {
    const id = `${r.owner}/${r.name}`.toLowerCase();
    if (!all.has(id))
      all.set(id, {
        owner: r.owner,
        name: r.name,
        hint: `${r.commits.toLocaleString("en-US")} ${r.commits === 1 ? "commit" : "commits"} of yours`,
        rank: r.commits,
      });
  }
  const q = query.trim().toLowerCase();
  return [...all.entries()]
    .filter(([id]) => !q || id.includes(q))
    .sort(([, a], [, b]) => b.rank - a.rank)
    .slice(0, YOURS_SHOWN)
    .map(([id, r]) => ({
      id: `mine:${id}`,
      group: "Your repositories",
      label: `${r.owner}/${r.name}`,
      href: `/gh/${r.owner}/${r.name}`,
      hint: r.hint,
      face: r.owner,
      kind: "repo" as const,
    }));
}

function merged(mine: SiteHit[], found: SiteHit[], mineFirst: boolean): SiteHit[] {
  const taken = new Set(mine.map((h) => h.href.toLowerCase()));
  const rest = found.filter((h) => !taken.has(h.href.toLowerCase()));
  if (mineFirst) return [...mine, ...rest];
  const you = rest.filter((h) => h.group === "You");
  return [...you, ...mine, ...rest.filter((h) => !you.includes(h))];
}

/** The Site-wide search for the signed-in person: their own repositories first, then people and repositories on GitHub, recent visits and a Versus with whoever is typed. Null when nobody is signed in. */
export function useSiteSearch(): SiteSearch | null {
  const { user } = useRouteContext({ from: "__root__" });
  const signedIn = !!user;
  const me = user?.login ?? null;
  const source = useLookupSource(me);
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMemo(
    () =>
      signedIn
        ? {
            bootstrap: async () => {
              const [mine, found] = await Promise.all([
                yours(client, me, ""),
                Promise.resolve(source.bootstrap()),
              ]);
              return merged(mine, found.map(hitOf), false);
            },
            search: async (query: string) => {
              const [mine, found] = await Promise.all([
                yours(client, me, query),
                source.search(query),
              ]);
              return merged(mine, found.map(hitOf), true);
            },
            open: (href: string) => void navigate({ to: href as "/" }),
          }
        : null,
    [signedIn, me, source, client, navigate],
  );
}
