import { createFileRoute } from "@tanstack/react-router";
import { env } from "#/server/env";
import { answer, clientAddress } from "#/server/http";
import { noSuchFile, serveWork } from "#/server/serve-work";
import { sharedWork } from "#/server/copies";
import { deps } from "#/server/viewer";

export const Route = createFileRoute("/api/work/s/$id/$file")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(async () => {
          const unknown = noSuchFile(params.file);
          if (unknown) return unknown;
          const d = deps();
          const address = clientAddress(request, env.CLIENT_IP_HEADER);
          return serveWork(d.db, address, await sharedWork(d, params.id), params.file);
        }),
    },
  },
});
