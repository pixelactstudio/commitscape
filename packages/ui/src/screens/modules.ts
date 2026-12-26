import type { Screen } from "../route";

/** The module under `src/` that draws each screen. */
export const SCREEN_MODULE: Record<Screen, string> = {
  overview: "screens/Overview.tsx",
  people: "screens/People.tsx",
  activity: "screens/Activity.tsx",
  commits: "screens/Commits.tsx",
  risk: "screens/Risk.tsx",
  releases: "screens/Releases.tsx",
  digest: "screens/Digest.tsx",
  deps: "screens/Deps.tsx",
  vitals: "screens/Vitals.tsx",
  universe: "screens/Terrain.tsx",
  code: "screens/Code.tsx",
  branches: "screens/Branches.tsx",
  pulls: "screens/Pulls.tsx",
  issues: "screens/Issues.tsx",
};

/** The modules a screen fetches beside its own to draw what an address asks for. */
export const PART_MODULE = {
  everyone: "screens/people/Everyone.tsx",
  person: "screens/Person.tsx",
  commitList: "screens/commits/CommitList.tsx",
  oneCommit: "screens/commits/OneCommit.tsx",
  pullLists: "screens/pulls/PullLists.tsx",
  pullsTime: "screens/pulls/PullsTime.tsx",
  onePull: "screens/pulls/OnePull.tsx",
  stage: "terrain/Stage.tsx",
  needs: "screens/deps/model.ts",
} as const;

/** Every module above. */
export const MODULES: readonly string[] = [
  ...Object.values(SCREEN_MODULE),
  ...Object.values(PART_MODULE),
];
