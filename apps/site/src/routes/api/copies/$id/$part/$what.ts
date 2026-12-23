import { createFileRoute } from "@tanstack/react-router";
import { serveCopy } from "#/server/serve-copy";
import { deps, viewerOf } from "#/server/viewer";

export const Route = createFileRoute("/api/copies/$id/$part/$what")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        serveCopy(deps(), viewerOf(request).address, request, params),
    },
  },
});
