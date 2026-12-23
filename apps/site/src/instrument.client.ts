import * as Sentry from "@sentry/tanstackstart-react";
import { plainReport } from "@commitscape/data/redact";
import { publicEnv } from "./lib/env";
import { ROUTES } from "./lib/routes";

if (publicEnv.PUBLIC_SENTRY_DSN) {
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
}
