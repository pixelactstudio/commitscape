import "@tanstack/react-start/server-only";
import type { Params } from "@commitscape/data";
import { gatheredEntry } from "./gathered";
import type { Deps, Row, Viewer } from "./repos";

export const OWNERS_COMPARE = "/api/codeowners/compare";

export const OWNERS_FILE = "/api/codeowners/file?";

type Asked = { path: string; params: Params; key: string };

/** A `/api/codeowners/compare` question with the repository's own CODEOWNERS file, as its Gathered Section holds it, put in the params the engine service reads; "gathering" while a gather is on its way, null when none can be. Its key stays the one asked, as the file is fixed by the head the pack is of. Any other question unchanged. */
export async function withOwnersFile(
  deps: Deps,
  viewer: Viewer,
  row: Row,
  asked: Asked,
): Promise<Asked | "gathering" | null> {
  if (asked.path !== OWNERS_COMPARE) return asked;
  const got = await gatheredEntry(deps, viewer, row, OWNERS_FILE);
  if (got.kind === "gathering") return "gathering";
  if (got.kind === "none") return null;
  return withOwnersText(asked, got.value);
}

/** A `/api/codeowners/compare` question with the CODEOWNERS file a Gathered Section holds put in its params; unchanged when the repository has none. */
export function withOwnersText(asked: Asked, value: unknown): Asked {
  const file = value as { path?: unknown; text?: unknown } | null;
  if (!file || typeof file.text !== "string") return asked;
  return {
    ...asked,
    params: {
      ...asked.params,
      owners: file.text,
      owners_path: typeof file.path === "string" ? file.path : "",
    },
  };
}
