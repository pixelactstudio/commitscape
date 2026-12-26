import "@tanstack/react-start/server-only";
import { DIGEST_PATH, key as keyOf, lastWeek, WEEK, type Digest } from "@commitscape/data";
import { now } from "@commitscape/server";
import { BAD_TOKEN, feedHolderOf, tokenViewer, type Holder } from "./api-tokens";
import { FEED_WEEKS, rssOf } from "./digest";
import { SiteError } from "./http";
import { reportEntry, type Deps } from "./repos";

export type FeedDeps = {
  deps: Deps;
  site: string;
  address: string;
  githubToken: (userId: string) => Promise<string | null>;
};

/** A repository's weekly digests as an RSS feed for the person whose feed key the address carries: the key opens only this repository, only one its person can read, and answers 401 once the token it was made from is revoked. */
export async function feedOf(
  f: FeedDeps,
  shown: string,
  key: string,
  owner: string,
  name: string,
): Promise<Response> {
  const holder: Holder | null = await feedHolderOf(f.deps.db, shown, key, owner, name);
  if (!holder) throw new SiteError(401, BAD_TOKEN, { reason: "bad_token" });
  const viewer = tokenViewer(holder, f.address, f.githubToken);
  const latest = lastWeek(now());
  const weeks = Array.from({ length: FEED_WEEKS }, (_, i) => latest - i * WEEK);
  const read = await Promise.all(
    weeks.map((from, i) =>
      reportEntry(f.deps, viewer, owner, name, keyOf(DIGEST_PATH, { from }), i === 0),
    ),
  );
  const digests = read.filter((d) => !!d) as Digest[];
  const home = `${f.site}/gh/${owner}/${name}`;
  return new Response(
    rssOf(
      `${owner}/${name}`,
      digests,
      `${home}?screen=digest`,
      (from) => `${home}?screen=digest&id=${from}`,
    ),
    {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "private, no-store",
        "referrer-policy": "no-referrer",
      },
    },
  );
}
