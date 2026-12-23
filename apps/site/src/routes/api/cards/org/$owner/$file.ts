import { createFileRoute } from "@tanstack/react-router";
import { serveCard } from "#/server/serve-card";

export const Route = createFileRoute("/api/cards/org/$owner/$file")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        serveCard(request, params.file, "organisation", { owner: params.owner }),
    },
  },
});
