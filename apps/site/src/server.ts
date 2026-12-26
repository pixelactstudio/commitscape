import { wrapFetchWithSentry } from "@sentry/tanstackstart-react";
import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { getViewer } from "./functions/account";
import { getCopy } from "./functions/copies";
import { getSharedWork } from "./functions/work";
import { CARDS_AHEAD, EVERY_VISITORS, makingAhead } from "./server/ahead";
import { bearerOf, holderOf } from "./server/api-tokens";
import { auth } from "./server/auth";
import { db, engine, reports, siteTokenOf } from "./server/context";
import { env } from "./server/env";
import { gate, unkept } from "./server/gate";
import { makeGitFiles } from "./server/git";
import { workDigestHooks } from "./server/hook-worker";
import { isCall, keeping, keptCall, keptResponse, listenForChanges } from "./server/kept";
import { keepReportsPlain, nameRequest } from "./server/telemetry";
import { deps } from "./server/viewer";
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

const answered = async (request: Request) => {
  const stopped = await gate(request, {
    fnBase,
    openFns,
    landing: env.PUBLIC_LANDING_URL,
    signedIn: () => signedIn(request),
    tokenHolder: () => tokenHolder(request),
  });
  return stopped ?? unkept(request, await handler.fetch(request), fnBase);
};

const QUIET_FOR = 2000;

let active = 0;
let answeredAt = 0;
const made = makingAhead(() => active > 0 || Date.now() - answeredAt < QUIET_FOR);
const draw = (path: string) =>
  made.later(path, async () => {
    const request = new Request(new URL(path, env.BETTER_AUTH_URL), {
      headers: { accept: "text/html" },
    });
    await (await answered(request)).arrayBuffer();
  });
const SCREENS = [
  "",
  "?screen=universe",
  "?screen=people",
  "?screen=people&view=all",
  "?screen=people&id=1",
  "?screen=activity",
  "?screen=pulls",
  "?screen=pulls&state=merged",
  "?screen=pulls&tab=time",
  "?screen=commits",
  "?screen=branches",
  "?screen=releases",
  "?screen=risk",
  "?screen=deps",
  "?screen=vitals",
  "?screen=digest",
  "?screen=issues&window=all",
];
let screensDrawn = false;
const ahead = {
  site: () => {
    made.later("card drawing", async () => (await import("./server/cards")).warmDrawing());
    made.later("pdf writing", async () => (await import("./server/work-pdf")).warmPdf());
    EVERY_VISITORS.forEach(draw);
  },
  repository: (owner: string, name: string) =>
    made.later(`cards ${owner}/${name}`, async () => {
      const { drawAhead } = await import("./server/cards");
      const site = new URL(env.BETTER_AUTH_URL).host;
      for (const kind of CARDS_AHEAD)
        await drawAhead({ ...deps(), site }, owner, name, kind).catch((e: unknown) =>
          console.warn(`not made ahead: card ${kind} ${owner}/${name}`, e),
        );
    }),
  files: (repoId: string) => made.later(`files ${repoId}`, () => makeGitFiles(deps(), repoId)),
  screens: (owner: string, name: string) => {
    if (screensDrawn) return;
    screensDrawn = true;
    for (const screen of SCREENS)
      made.later(`screen ${screen}`, async () => {
        const url = new URL(`/gh/${owner}/${name}${screen}`, env.BETTER_AUTH_URL);
        const page = await handler.fetch(new Request(url, { headers: { accept: "text/html" } }));
        await page.arrayBuffer();
      });
  },
};

const site = wrapFetchWithSentry({
  async fetch(request: Request) {
    await siteTokenOf().ready();
    warmSite(env.DATABASE_URL, () => ({ db: db(), storage: reports(), engine: engine(), ahead }));
    workDigestHooks(env.DATABASE_URL);
    listenForChanges(env.DATABASE_URL);
    return keeping(request, fnBase, () => answered(request));
  },
});

export default createServerEntry({
  async fetch(request: Request) {
    nameRequest(request, fnBase);
    active += 1;
    try {
      if (isCall(request)) return await keptCall(request, async () => site.fetch(request));
      return (await keptResponse(request, fnBase)) ?? (await site.fetch(request));
    } finally {
      active -= 1;
      answeredAt = Date.now();
    }
  },
});
