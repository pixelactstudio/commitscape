import { createFileRoute } from "@tanstack/react-router";
import { catalog } from "#/server/catalog";
import { json } from "#/server/http";

export const Route = createFileRoute("/api/reports/catalog")({
  server: {
    handlers: {
      GET: () => json(catalog(), 200, { "cache-control": "public, max-age=300" }),
    },
  },
});
