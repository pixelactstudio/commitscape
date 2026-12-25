import { gunzipSync } from "node:zlib";
import type { Storage } from "./storage";

/** Where a repository's Gathered Sections are kept: one gzipped JSON object of answers by key, named by the head they were gathered at. */
export const gatheredKey = (repoId: string, head: string | null) =>
  `gathered/${repoId}/${head ?? "empty"}.json.gz`;

/** Where the Gathered Sections that are ready early are kept until the rest is. */
export const gatheredEarlyKey = (repoId: string, head: string | null) =>
  `gathered/${repoId}/${head ?? "empty"}-early.json.gz`;

/** The Gathered Sections stored under `key`, read without a cache because a gather at the same head writes the same key again; null when there are none. */
export async function readGathered(
  storage: Storage,
  key: string,
): Promise<Record<string, unknown> | null> {
  const object = await storage.get(key);
  if (!object) return null;
  const bytes =
    object.body[0] === 0x1f && object.body[1] === 0x8b
      ? gunzipSync(object.body)
      : Buffer.from(object.body);
  const value = JSON.parse(bytes.toString("utf8")) as unknown;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
