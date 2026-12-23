import { createFileRoute } from "@tanstack/react-router";
import { answer } from "#/server/http";
import { serveWork } from "#/server/serve-work";
import { sharedWork } from "#/server/copies";
import { deps } from "#/server/viewer";

export const Route = createFileRoute("/api/work/s/$id/$file")({
  server: {
    handlers: {
      GET: ({ params }) =>
        answer(async () => serveWork(await sharedWork(deps(), params.id), params.file)),
    },
  },
});
