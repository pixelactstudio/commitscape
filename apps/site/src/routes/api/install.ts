import { createFileRoute } from "@tanstack/react-router";
import { returnTo } from "#/lib/access";
import { env } from "#/server/env";

export const Route = createFileRoute("/api/install")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const url = new URL(request.url);
        const slug = env.GITHUB_APP_SLUG;
        const back = returnTo(url.searchParams.get("back"));
        const to = slug
          ? `https://github.com/apps/${slug}/installations/new?state=${encodeURIComponent(back)}`
          : "/me";
        return new Response(null, { status: 302, headers: { location: to } });
      },
    },
  },
});
