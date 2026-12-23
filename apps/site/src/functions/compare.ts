import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { MAX_COMPARED, MIN_COMPARED } from "@commitscape/data";
import { comparisonOf } from "#/server/comparison";
import { deps, profileViewer } from "#/server/viewer";

export const compareInput = z.object({
  repos: z
    .array(z.string().regex(/^[^/\s]{1,100}\/[^/\s]{1,100}$/))
    .min(MIN_COMPARED)
    .max(MAX_COMPARED)
    .refine((r) => new Set(r.map((n) => n.toLowerCase())).size === r.length),
});

/** The input of a comparison, or a 400 when it is not two to four distinct owner/name names. */
export function comparedInput(input: unknown): z.infer<typeof compareInput> {
  const parsed = compareInput.safeParse(input);
  if (!parsed.success)
    throw Object.assign(
      new Error(`Compare ${MIN_COMPARED} to ${MAX_COMPARED} repositories, each named owner/name.`),
      { status: 400 },
    );
  return parsed.data;
}

/** Two to four repositories side by side in one answer: every number, word and drawing Compare shows. */
export const getComparison = createServerFn({ method: "GET" })
  .validator(comparedInput)
  .handler(({ data }) => comparisonOf(deps(), profileViewer(getRequest()), data.repos));
