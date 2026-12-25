export const PUBLIC_GLOBAL = "__COMMITSCAPE_PUBLIC__";

declare global {
  interface Window {
    [PUBLIC_GLOBAL]?: Record<string, string | undefined>;
  }
}

const written = typeof window === "undefined" ? {} : (window[PUBLIC_GLOBAL] ?? {});

/** The browser's settings, read at run time from what the server checked (`server/env.ts`) and wrote into the page. */
export const publicEnv = {
  PUBLIC_SENTRY_DSN: written.PUBLIC_SENTRY_DSN || undefined,
  PUBLIC_POSTHOG_KEY: written.PUBLIC_POSTHOG_KEY || undefined,
  PUBLIC_POSTHOG_HOST: written.PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
  PUBLIC_LANDING_URL: written.PUBLIC_LANDING_URL || undefined,
};
