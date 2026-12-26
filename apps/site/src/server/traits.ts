import "@tanstack/react-start/server-only";
import {
  achievementsOf,
  archetypeChecks,
  archetypesOf,
  type Achievement,
  type Archetype,
  type ArchetypeCheck,
  type Profile,
  type TraitInput,
} from "@commitscape/data";
import { survivingTotal } from "./engine";
import { SiteError } from "./http";
import { profileNow, type ProfileDeps, type ProfileViewer } from "./profiles";

export type Traits = {
  archetypes: Archetype[];
  achievements: Achievement[];
  complete: boolean;
  checks?: ArchetypeCheck[];
  reading?: boolean;
};

/** A person's Archetypes, from their public work whoever asks, so that everyone reads the same, and their Achievements, from the work the reader's own copy of the Profile counts; both with their pull requests and their counted Surviving Lines. Someone hidden is told theirs from their own copy, which nobody else sees. With `wait` false they come from what is stored, and `reading` says that not all their pull requests are read yet. */
export async function traitsOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  wait = true,
): Promise<Traits> {
  const mine = await viewer.login().catch(() => null);
  const self = mine?.toLowerCase() === login.toLowerCase();
  const [p, engine] = await Promise.all([
    profileNow(deps, viewer, login, { full: true, wait }),
    survivingTotal(deps.db, login),
  ]);
  const open = self
    ? await profileNow(deps, { ...viewer, login: async () => null }, login, {
        full: true,
        wait,
      }).catch((e: unknown) => {
        if (e instanceof SiteError && e.status === 404) return p;
        throw e;
      })
    : p;
  const inputOf = (of: Profile): TraitInput => ({
    totals: of.totals,
    years: of.years,
    prs: of.prs,
    calendar: of.calendar,
    complete: of.read.complete,
    engine: engine ? { surviving: engine.surviving, oldest: engine.oldest } : null,
    now: Math.floor(Date.now() / 1000),
  });
  return {
    archetypes: archetypesOf(inputOf(open)),
    achievements: achievementsOf(inputOf(p)),
    complete: p.read.complete && open.read.complete,
    checks: archetypeChecks(inputOf(open)),
    ...([p, open].some((of) => of.read.reading && !of.read.complete) ? { reading: true } : {}),
  };
}
