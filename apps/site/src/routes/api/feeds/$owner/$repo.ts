import { createFileRoute } from "@tanstack/react-router";
import { githubTokenOf } from "#/server/auth";
import { env } from "#/server/env";
import { feedOf } from "#/server/feed";
import { answer, clientAddress } from "#/server/http";
import { deps } from "#/server/viewer";

export const Route = createFileRoute("/api/feeds/$owner/$repo")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(() =>
          feedOf(
            {
              deps: deps(),
              site: env.BETTER_AUTH_URL.replace(/\/$/, ""),
              address: clientAddress(request, env.CLIENT_IP_HEADER),
              githubToken: (userId) => githubTokenOf(userId),
            },
            new URL(request.url).searchParams.get("t") ?? "",
            new URL(request.url).searchParams.get("key") ?? "",
            params.owner,
            params.repo,
          ),
        ),
    },
  },
});
