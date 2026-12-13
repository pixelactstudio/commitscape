import { GATHERED_KEYS } from "./sections";

export { GATHERED_KEYS };

/** The paths of the Gathered Sections, which the Site answers from what the Builder gathered rather than from the engine service. */
export const GATHERED_PATHS: readonly string[] = GATHERED_KEYS.map((k) =>
  k.slice(0, k.indexOf("?") < 0 ? k.length : k.indexOf("?")),
);

/** Whether a path is a Gathered Section's. */
export const isGatheredPath = (path: string): boolean => GATHERED_PATHS.includes(path);

/** What the Site answers, with HTTP 202, for a Gathered Section it is still gathering. */
export type Gathering = { gathering: true };

/** Whether an answer says its Gathered Section is still being gathered. */
export function isGathering(value: unknown): value is Gathering {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { gathering?: unknown }).gathering === true &&
    Object.keys(value).length === 1
  );
}
