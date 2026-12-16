import "@tanstack/react-start/server-only";
import { REPO_DIGEST_QUEUE, startQueue } from "@commitscape/server";
import { tokenViewer } from "./api-tokens";
import { githubTokenOf } from "./auth";
import { sendHooks, type HookDeps } from "./digest-hooks";
import { env } from "./env";
import { reportEntry } from "./repos";
import { deps } from "./viewer";

let started = false;

/** What sending the weekly digests needs: the Site's own dependencies, its address, and each person read through their own GitHub token. */
export function hookDeps(): HookDeps {
  return {
    ...deps(),
    site: env.BETTER_AUTH_URL.replace(/\/$/, ""),
    viewerOf: (userId, hookId) =>
      tokenViewer({ tokenId: `hook-${hookId}`, userId }, "digest-webhook", (u) => githubTokenOf(u)),
    entry: (d, viewer, owner, name, key) => reportEntry(d, viewer, owner, name, key, false),
  };
}

/** Works the weekly job the Builder schedules: sends each Slack or Discord webhook last week's digest. Started once per process; a failure to start is tried again on the next request. */
export function workDigestHooks(url: string): void {
  if (started) return;
  started = true;
  void startQueue(url, { worker: false })
    .then((boss) =>
      boss.work(REPO_DIGEST_QUEUE, { batchSize: 1 }, async () => {
        await sendHooks(hookDeps());
      }),
    )
    .catch((e: unknown) => {
      started = false;
      console.error("digest webhooks:", e);
    });
}
