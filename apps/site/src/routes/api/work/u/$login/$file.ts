import { createFileRoute } from "@tanstack/react-router";
import { chosenWork } from "@commitscape/data";
import { env } from "#/server/env";
import { answer, clientAddress } from "#/server/http";
import { noSuchFile, serveWork } from "#/server/serve-work";
import { profileDeps, profileViewer } from "#/server/viewer";
import { workOf } from "#/server/work";

export const Route = createFileRoute("/api/work/u/$login/$file")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(async () => {
          const unknown = noSuchFile(params.file);
          if (unknown) return unknown;
          const q = new URL(request.url).searchParams;
          const d = profileDeps();
          const work = await workOf(d, profileViewer(request), params.login, {
            from: q.get("from") ?? "",
            to: q.get("to") ?? "",
            filter: q.get("filter"),
          });
          const show = q.get("show");
          return serveWork(
            d.db,
            clientAddress(request, env.CLIENT_IP_HEADER),
            chosenWork(work, {
              off: q.get("off")?.split(","),
              prsOnly: q.get("prs") === "only",
              show: show === "counts" || show === "hidden" ? show : undefined,
            }),
            params.file,
          );
        }),
    },
  },
});
