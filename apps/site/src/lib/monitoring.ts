import type { AnyRouter } from "@tanstack/react-router";
import { publicEnv } from "#/lib/env";
import { afterIdle } from "#/lib/idle";

type Reporter = typeof import("#/lib/sentry");

let reporter: Promise<Reporter> | null = null;
let router: AnyRouter | null = null;
const early: unknown[] = [];

const onError = (e: ErrorEvent) => void early.push(e.error ?? e.message);
const onRejection = (e: PromiseRejectionEvent) => void early.push(e.reason);

function load(): Promise<Reporter> {
  reporter ??= import("#/lib/sentry").then((sentry) => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    sentry.start(router, early.splice(0));
    return sentry;
  });
  return reporter;
}

/** Reports errors to Sentry, when the Site has a project there: what breaks before Sentry is loaded, once the page is idle, is kept and sent then. */
export function startMonitoring(): void {
  if (!publicEnv.PUBLIC_SENTRY_DSN) return;
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  afterIdle(() => void load().catch(() => {}));
}

/** Gives Sentry the router, whose page changes it times. */
export function monitorRouter(r: AnyRouter): void {
  router = r;
}

/** Reports an error the page caught; its id at Sentry, or null when nothing is reported. */
export async function report(error: unknown): Promise<string | null> {
  if (!publicEnv.PUBLIC_SENTRY_DSN) return null;
  return load().then(
    (sentry) => sentry.capture(error),
    () => null,
  );
}
