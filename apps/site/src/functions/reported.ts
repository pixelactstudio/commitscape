import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { REPORTED_MAX, reportedOf } from "#/server/reported";
import { deps } from "#/server/viewer";

/** Which of the repositories asked about have a public Report on the Site. */
export const getReported = createServerFn({ method: "POST" })
  .validator(z.object({ repos: z.array(z.string().max(201)).max(REPORTED_MAX) }))
  .handler(({ data }) => reportedOf(deps(), data.repos));
