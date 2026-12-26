import * as Sentry from "@sentry/tanstackstart-react";
import type { AnyRouter } from "@tanstack/react-router";
import { plainReport } from "@commitscape/data/redact";
import { publicEnv } from "#/lib/env";
import { ROUTES } from "#/lib/routes";

/** Starts Sentry with everything it is sent made plain, times the router's page changes and sends the errors kept until now. */
export function start(router: AnyRouter | null, early: readonly unknown[]): void {
  const place = { host: window.location.host, routes: ROUTES };
  Sentry.init({
    dsn: publicEnv.PUBLIC_SENTRY_DSN,
    tracesSampleRate: 0.1,
    beforeSend: (event) => plainReport(event, place),
    beforeSendSpan: (span) => plainReport(span, place),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  })?.on("createDsc", (dsc) => {
    delete dsc.transaction;
  });
  if (router) Sentry.addIntegration(Sentry.tanstackRouterBrowserTracingIntegration(router));
  for (const error of early)
    Sentry.captureException(error, { mechanism: { type: "onerror", handled: false } });
}

/** Sends an error the page caught; its id at Sentry. */
export const capture = (error: unknown): string => Sentry.captureException(error);
