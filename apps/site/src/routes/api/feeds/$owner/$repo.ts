import { createFileRoute } from "@tanstack/react-router";
import { githubTokenOf } from "#/server/auth";
import { env } from "#/server/env";
import { feedOf } from "#/server/feed";
import { answer, clientAddress } from "#/server/http";
import { isMondayFeed, mondayFeed } from "#/server/monday";
import { deps } from "#/server/viewer";

export const Route = createFileRoute("/api/feeds/$owner/$repo")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(() => {
          const asked = new URL(request.url).searchParams;
          const from = {
            deps: deps(),
            site: env.BETTER_AUTH_URL.replace(/\/$/, ""),
            address: clientAddress(request, env.CLIENT_IP_HEADER),
            githubToken: (userId: string) => githubTokenOf(userId),
          };
          const [shown, key] = [asked.get("t") ?? "", asked.get("key") ?? ""];
          return isMondayFeed(params.owner, params.repo)
            ? mondayFeed(from, shown, key)
            : feedOf(from, shown, key, params.owner, params.repo);
        }),
    },
  },
});
