import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PullsReading } from "@commitscape/data";
import type { GitSource } from "../git/source";
import { READING_EVERY } from "./queries";

const REFRESHED = new Set([
  "pulls",
  "pulls-pages",
  "pull-waits",
  "pull-stats",
  "pull-authors",
  "pull-labels",
]);

/** While pull requests are still read, asks again for what is on the page every so often, in place: the old answer stays until the new one comes. A list scrolled past its first page is left as it is. */
export function useWhileReading(
  git: Pick<GitSource, "id">,
  reading: PullsReading | null | undefined,
) {
  const client = useQueryClient();
  const going = !!reading?.going;
  const reads = !!reading;
  useEffect(() => {
    if (!reads) return;
    const timer = setInterval(
      () =>
        void client.invalidateQueries({
          refetchType: "active",
          predicate: (q) => {
            const [root, id, kind] = q.queryKey;
            if (root !== "git" || id !== git.id || !REFRESHED.has(String(kind))) return false;
            const data = q.state.data as { pages?: unknown[] } | undefined;
            return !(kind === "pulls-pages" && (data?.pages?.length ?? 0) > 1);
          },
        }),
      going ? READING_EVERY : 4 * READING_EVERY,
    );
    return () => clearInterval(timer);
  }, [client, git.id, going, reads]);
}
