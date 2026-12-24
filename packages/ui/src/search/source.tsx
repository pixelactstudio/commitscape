import { createContext, useContext, useEffect } from "react";
import type { SearchHit, SearchKindId } from "./model";

export type SearchSource = {
  /** Names this source and its Window, for what was asked of it to be kept by. */
  key: string;
  /** The repository on screen. */
  repo: { owner: string; name: string };
  kinds: readonly SearchKindId[];
  pages: readonly SearchHit[];
  find: (q: string, kind: SearchKindId | null) => Promise<SearchHit[]>;
};

export const SearchSourceContext = createContext<(source: SearchSource | null) => void>(() => {});

/** Lends the page's own answers to the one Search while the page is on screen; give it a memoised source. */
export function useSearchSource(source: SearchSource | null) {
  const lend = useContext(SearchSourceContext);
  useEffect(() => {
    lend(source);
    return () => lend(null);
  }, [lend, source]);
}
