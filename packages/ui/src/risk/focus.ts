import type { Risk, RiskPerson } from "@commitscape/data";

/** The Hotspots a person changed, when the Focus names one: those their Risk answer lists. */
export function theirHotspots(risk: Risk, theirs: RiskPerson | null): Risk {
  if (!theirs) return risk;
  const paths = new Set(theirs.hotspots.map((h) => h.path));
  const hotspots = risk.hotspots.filter((h) => paths.has(h.path));
  const page = risk.lists.hotspots;
  return {
    ...risk,
    hotspots,
    lists: page
      ? { ...risk.lists, hotspots: { ...page, total: hotspots.length, shown: hotspots.length } }
      : risk.lists,
  };
}

/** The Knowledge Islands a person holds, when the Focus names one. */
export function theirIslands(risk: Risk, person: number | undefined): Risk {
  if (person === undefined) return risk;
  const islands = risk.islands.filter((i) => i.owner.person.id === person);
  const page = risk.lists.islands;
  return {
    ...risk,
    islands,
    lists: page
      ? { ...risk.lists, islands: { ...page, total: islands.length, shown: islands.length } }
      : risk.lists,
  };
}
