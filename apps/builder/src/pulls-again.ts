export const STALLED_RUNS = 5;
export const MOST_PAUSE_SECONDS = 3600;

export type Run = {
  attempt: number;
  progress: boolean;
  wait: number | null;
  base: number;
};

/** When a pull request job runs again after a run that wants one: after `base` seconds, or what GitHub asked for if longer, once a run kept something; after a run that kept nothing, with a pause that doubles each time, never above an hour; and not at all once `STALLED_RUNS` runs in a row kept nothing. `attempt` is how many runs in a row kept nothing so far; a run that kept something starts the count again. */
export function runAgain(run: Run): { attempt: number; after: number } | null {
  const attempt = run.progress ? 0 : run.attempt + 1;
  if (attempt >= STALLED_RUNS) return null;
  const grown = attempt === 0 ? 0 : run.base * 2 ** attempt;
  return { attempt, after: Math.min(MOST_PAUSE_SECONDS, Math.max(run.base, run.wait ?? 0, grown)) };
}
