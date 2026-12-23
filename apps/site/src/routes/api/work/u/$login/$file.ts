import { createFileRoute } from "@tanstack/react-router";
import { chosenWork } from "@commitscape/data";
import { answer } from "#/server/http";
import { serveWork } from "#/server/serve-work";
import { profileDeps, profileViewer } from "#/server/viewer";
import { workOf } from "#/server/work";

export const Route = createFileRoute("/api/work/u/$login/$file")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(async () => {
          const q = new URL(request.url).searchParams;
          const work = await workOf(profileDeps(), profileViewer(request), params.login, {
            from: q.get("from") ?? "",
            to: q.get("to") ?? "",
            filter: q.get("filter"),
          });
          const show = q.get("show");
          return serveWork(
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
