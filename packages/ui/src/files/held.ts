import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isFolderPath } from "../code/address";
import { readable, storyQuery, textQuery } from "../code/data";
import type { GitSource } from "../git/source";

export const HOLD_MOST = 3000;

/** The path to show: the one the address names. When it is another file than the one on show, that one stays until the new one's text is read, for at most three seconds, so a page never goes blank and comes back. Folders are shown at once. */
export function useHeldPath(
  git: GitSource,
  wanted: string,
): { shown: string; waiting: boolean } {
  const client = useQueryClient();
  const [shown, setShown] = useState(wanted);
  useEffect(() => {
    if (wanted === shown) return;
    if (isFolderPath(wanted) || isFolderPath(shown)) {
      setShown(wanted);
      return;
    }
    let current = true;
    const arrive = () => {
      if (current) setShown(wanted);
    };
    const late = setTimeout(arrive, HOLD_MOST);
    void (async () => {
      const story = await client.fetchQuery(storyQuery(git, wanted));
      if (story.file && readable(story))
        await client.fetchQuery(textQuery(git, story.raw, wanted, story.file.sha));
    })()
      .catch(() => undefined)
      .then(arrive);
    return () => {
      current = false;
      clearTimeout(late);
    };
  }, [client, git, wanted, shown]);
  return { shown, waiting: shown !== wanted };
}
