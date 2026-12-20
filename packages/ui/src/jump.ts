import type { Route } from "./route";

export type JumpData = {
  group: string;
  to: Partial<Route>;
  login?: string | null;
  hint?: string;
  meta?: string;
  file?: string;
  words?: string;
};

export type Jump = { id: string; label: string; auxiliaryData?: JumpData };

export type JumpSource = { bootstrap(): Promise<Jump[]>; search(query: string): Promise<Jump[]> };

const PER_GROUP = 12;

const textOf = (i: Jump) => `${i.label} ${i.auxiliaryData?.words ?? ""}`.toLowerCase();

/** Where ⌘K can go in a Report: the screens before anything is typed, then everything whose name (or other words it is known by, a login or a number) holds every word typed, names that begin with the first word first, at most twelve of a kind, and the commits that mention it. */
export function jumpSource(items: Promise<Jump[]>): JumpSource {
  const shown = (list: Jump[]) => {
    const seen = new Map<string, number>();
    return list
      .filter((i) => {
        const g = i.auxiliaryData?.group ?? "";
        const n = (seen.get(g) ?? 0) + 1;
        seen.set(g, n);
        return n <= PER_GROUP;
      })
      .slice(0, 60);
  };
  return {
    bootstrap: async () => shown((await items).filter((i) => i.auxiliaryData?.group === "Screens")),
    async search(query) {
      const all = await items;
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      if (words.length === 0) return shown(all);
      const commits: Jump = {
        id: `commits:${query.trim()}`,
        label: `Commits that mention “${query.trim()}”`,
        auxiliaryData: {
          group: "Commits",
          to: { screen: "commits", q: query.trim(), id: undefined, file: undefined },
        },
      };
      const found = all.filter((i) => {
        const text = textOf(i);
        return words.every((w) => text.includes(w));
      });
      const first = words[0] ?? "";
      const leading = found.filter((i) => textOf(i).startsWith(first));
      return [...shown([...leading, ...found.filter((i) => !leading.includes(i))]), commits];
    },
  };
}
