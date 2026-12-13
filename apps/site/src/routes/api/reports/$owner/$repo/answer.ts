import { createFileRoute } from "@tanstack/react-router";
import { askedKey } from "#/server/answers";
import { csvOf, keyOfQuery } from "#/server/catalog";
import { answer, SiteError } from "#/server/http";
import { sendPacked } from "#/server/packed";
import { reportAnswer, reportEntry } from "#/server/repos";
import { apiViewerOf, deps } from "#/server/viewer";

const FORMATS = ["json", "csv"];

export const Route = createFileRoute("/api/reports/$owner/$repo/answer")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        answer(async () => {
          const url = new URL(request.url);
          const key = keyOfQuery(url.searchParams);
          const at = url.searchParams.get("at");
          const format = url.searchParams.get("format") ?? "json";
          if (key.length === 0 || key.length > 2000)
            throw new SiteError(
              400,
              "Ask a question to the Report: key=<path>?<params>, or path=<path> with its params. /api/reports/catalog lists them.",
              { reason: "bad_question" },
            );
          if (at !== null && !/^\d{1,15}$/.test(at))
            throw new SiteError(400, "at must be a whole number.", { reason: "bad_question" });
          if (!FORMATS.includes(format))
            throw new SiteError(400, "format must be json or csv.", { reason: "bad_format" });
          const viewer = await apiViewerOf(request);
          if (format === "csv") {
            const value = await reportEntry(deps(), viewer, params.owner, params.repo, key);
            const asked = askedKey(key);
            if (value === null)
              throw new SiteError(404, "The Report does not hold that answer.", {
                reason: "not_in_report",
              });
            const list =
              typeof asked.params.list === "string" && asked.params.list !== ""
                ? asked.params.list
                : null;
            const name = `${params.repo}-${asked.path.slice("/api/".length).replace(/\//g, "-")}${list ? `-${list}` : ""}.csv`;
            return new Response(csvOf(asked.path, value, list), {
              headers: {
                "content-type": "text/csv; charset=utf-8",
                "content-disposition": `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
                "cache-control": "private, max-age=60",
                vary: "cookie, authorization",
              },
            });
          }
          const found = await reportAnswer(
            deps(),
            viewer,
            params.owner,
            params.repo,
            key,
            at === null ? null : Number(at),
            request.headers.get("if-none-match"),
          );
          const headers = {
            etag: found.etag,
            "cache-control": found.cacheControl,
            vary: "cookie, authorization, accept-encoding",
          };
          if (!found.packed) return new Response(null, { status: 304, headers });
          return sendPacked(request, found.packed, headers, found.status);
        }),
    },
  },
});
