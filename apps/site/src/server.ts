import { wrapFetchWithSentry } from "@sentry/tanstackstart-react";
import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { getViewer } from "./functions/account";
import { getCopy } from "./functions/copies";
import { getSharedWork } from "./functions/work";
import { bearerOf, holderOf } from "./server/api-tokens";
import { auth } from "./server/auth";
import { db, engine, reports, siteTokenOf } from "./server/context";
import { env } from "./server/env";
import { gate, unkept } from "./server/gate";
import { workDigestHooks } from "./server/hook-worker";
import { keepReportsPlain, nameRequest } from "./server/telemetry";
import { warmSite } from "./server/warm";

keepReportsPlain(new URL(env.BETTER_AUTH_URL).host);

const openFns = new Set([getViewer.url, getCopy.url, getSharedWork.url]);
const fnBase = process.env.TSS_SERVER_FN_BASE ?? "/_serverFn/";

const signedIn = (request: Request) =>
  auth.api
    .getSession({ headers: request.headers })
    .then((s) => s !== null)
    .catch(() => false);

const tokenHolder = async (request: Request) => {
  const bearer = bearerOf(request);
  return bearer !== null && (await holderOf(db(), bearer).catch(() => null)) !== null;
};

export default createServerEntry(
  wrapFetchWithSentry({
    async fetch(request: Request) {
      nameRequest(request, fnBase);
      await siteTokenOf().ready();
      warmSite(env.DATABASE_URL, () => ({ db: db(), storage: reports(), engine: engine() }));
      workDigestHooks(env.DATABASE_URL);
      const stopped = await gate(request, {
        fnBase,
        openFns,
        landing: env.PUBLIC_LANDING_URL,
        signedIn: () => signedIn(request),
        tokenHolder: () => tokenHolder(request),
      });
      return stopped ?? unkept(request, await handler.fetch(request), fnBase);
    },
  }),
);
