import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { eachTime } from "@commitscape/server";
import { db, siteAnalytics } from "#/server/context";
import { sawRepository } from "#/server/dashboard";
import { buildProgress } from "#/server/build-progress";
import { commitAskOf, reportCommitPage } from "#/server/commits";
import { lookup, reportEntry, reportHead, requestBuild } from "#/server/repos";
import { deps, viewerOf } from "#/server/viewer";

const repo = z.object({ owner: z.string().min(1).max(100), repo: z.string().min(1).max(100) });

/** What the Site knows of a repository; each repository page served is counted once in ten minutes per person, with or without a Report, and a signed-in person's opening of a Report lists the repository among theirs. */
export const getLookup = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(async ({ data }) => {
    const request = getRequest();
    const viewer = viewerOf(request);
    const found = await lookup(deps(), viewer, data.owner, data.repo);
    if (found.status !== "not_found") {
      const s = await viewer.session();
      if (s && found.report && found.status === "ok")
        await sawRepository(db(), s.userId, found.id).catch(() => undefined);
      eachTime(request, ({ headers }) =>
        siteAnalytics().capture(
          "repository page served",
          { userId: s?.userId ?? null, headers },
          {
            report: !!found.report,
            lines: found.report?.lines ?? false,
            private: found.access !== "public",
          },
          found.id,
        ),
      );
    }
    return found;
  });

/** Starts a Build of a repository, and counts it when one is queued. */
export const startBuild = createServerFn({ method: "POST" })
  .validator(repo)
  .handler(async ({ data }) => {
    const request = getRequest();
    const viewer = viewerOf(request);
    const asked = Math.floor(Date.now() / 1000);
    const after = await requestBuild(deps(), viewer, data.owner, data.repo);
    const who = await viewer.session();
    if (who && after.build) await sawRepository(db(), who.userId, after.id).catch(() => undefined);
    if (after.build?.state === "queued" && after.build.requestedAt >= asked) {
      siteAnalytics().capture(
        "build requested",
        { userId: who?.userId ?? null, headers: request.headers },
        { first: !after.report, private: after.access !== "public" },
      );
    }
    return after;
  });

/** The last Build of a repository, step by step: what each step found, how far it is and how long it has left. */
export const getBuildProgress = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(async ({ data }) =>
    buildProgress(deps(), viewerOf(getRequest()), data.owner, data.repo),
  );

/** A Report's meta and Windows. */
export const getReportHead = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(async ({ data }) => {
    const head = await reportHead(deps(), viewerOf(getRequest()), data.owner, data.repo);
    return {
      at: head.at,
      meta: head.index.meta,
      logins: head.logins,
      private: head.private,
      ranges: head.ranges,
    };
  });

/** One answer of a Report. */
export const getReportEntry = createServerFn({ method: "GET" })
  .validator(repo.extend({ key: z.string().min(1).max(2000) }))
  .handler(
    async ({ data }) =>
      (await reportEntry(deps(), viewerOf(getRequest()), data.owner, data.repo, data.key)) ?? null,
  );

/** One page of a Report's Commit List, asked with the commits API's own query, for the pages the server draws. */
export const getCommitPage = createServerFn({ method: "GET" })
  .validator(repo.extend({ search: z.string().max(3000) }))
  .handler(async ({ data }) => {
    const found = await reportCommitPage(
      deps(),
      viewerOf(getRequest()),
      data.owner,
      data.repo,
      commitAskOf(new URLSearchParams(data.search)),
    );
    return found.page;
  });
