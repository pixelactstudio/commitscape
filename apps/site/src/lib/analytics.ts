import { featuresAt, type Level, type Region } from "@commitscape/data/analytics";
import { isLinkPage } from "#/lib/access";
import { publicEnv } from "#/lib/env";
import { POSTHOG_FILES } from "#/lib/posthog-files";

export type Person = {
  id: string;
  login: string | null;
  name: string | null;
  image: string | null;
};

export type Live = { region: Region; level: Level; signedIn: boolean };

type Counter = typeof import("#/lib/posthog");

let live: Live | null = null;
let counter: Counter | null = null;
let waiting: ((counter: Counter) => void)[] = [];

function tell(what: (counter: Counter) => void): void {
  if (counter) what(counter);
  else waiting.push(what);
}

const counts = (key: string | undefined, path: string) => !!key && !isLinkPage(path);

/** The files a page names in its head for the browser to fetch beside the page's own code: PostHog's, where visits are counted, and none on a page a link opens. */
export const analyticsFiles = (
  key: string | undefined,
  path: string,
  files = POSTHOG_FILES,
): readonly string[] => (counts(key, path) ? files : []);

/** Fetches PostHog's code where the visit to this address is counted, so it can start when React has taken the page over and need not be fetched then. */
export function fetchAnalytics(path: string): void {
  if (counts(publicEnv.PUBLIC_POSTHOG_KEY, path)) import("#/lib/posthog").catch(() => undefined);
}

/** Starts PostHog once, as soon as its code is here; what it is told before then waits for it. */
export function startAnalytics(region: Region, level: Level, signedIn: boolean): void {
  const key = publicEnv.PUBLIC_POSTHOG_KEY;
  if (!key || live) return;
  const now: Live = { region, level, signedIn };
  live = now;
  void import("#/lib/posthog").then(
    (loaded) => {
      loaded.start(key, now);
      counter = loaded;
      const told = waiting;
      waiting = [];
      for (const what of told) what(loaded);
    },
    () => {
      live = null;
      waiting = [];
    },
  );
}

/** Whether PostHog runs and records sessions at this level in the visitor's region. */
export function recording(level: Level): boolean {
  return live !== null && level === "full" && featuresAt(live.region, "full").has("replay");
}

/** Records the visit, or stops. */
export function record(on: boolean): void {
  if (live) tell((c) => c.record(on));
}

/** Puts PostHog at a level: opted in with the person identified at full, cookieless at basic. */
export function applyLevel(level: Level, person: Person | null): void {
  if (!live) return;
  live.level = level;
  live.signedIn = person !== null;
  const at = { ...live };
  tell((c) => c.putAt(at, person));
}

/** Sends one of the Site's own moments from the browser, when PostHog is running and the visitor's choice allows it. */
export function track(
  event: string,
  properties: Record<string, string | number | boolean | null> = {},
): void {
  if (live) tell((c) => c.capture(event, properties));
}

/** Counts signing out and forgets the person, so the next visitor in this browser starts anew. */
export function forgetPerson(): void {
  if (!live) return;
  track("signed out");
  tell((c) => c.forget());
  live.signedIn = false;
}
