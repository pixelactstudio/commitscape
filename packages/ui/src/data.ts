import { createContext, useContext } from "react";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { isGathering, key, NOT_IN_REPORT, type DataSource, type Params } from "@commitscape/data";
import { reasonOf } from "./arriving/failureWords";

export const SourceContext = createContext<DataSource | null>(null);

export const StaleContext = createContext(false);

export function useSource(): DataSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error("No Data Source: wrap the app in <SourceContext value={…}>.");
  return source;
}

export type Loaded<T> = {
  data: T | null;
  error: string | null;
  stale: boolean;
};

export type Answer<T> = { data: T; error: null } | { data: null; error: string };

const KEPT = 30 * 60_000;

/** How long an answer of one Report stays in the browser after its screen is left; the server keeps its own for the one request. */
export const keptFor = () => (typeof window === "undefined" ? {} : { gcTime: KEPT });

/** The TanStack Query options for one answer, shared by loaders and screens; a missing answer is a value, not a throw. */
export function dataQuery<T>(source: DataSource, path: string, params: Params) {
  return {
    queryKey: ["report", source.id, key(path, params)] as const,
    queryFn: (): Promise<Answer<T>> =>
      source.get<T>(path, params).then(
        (data) => ({ data, error: null }),
        (e: unknown) => ({ data: null, error: reasonOf(e) }),
      ),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
    ...keptFor(),
  };
}

/** One answer from the Data Source; suspends until it is there, so the server draws it and streams it in. */
export function useData<T>(path: string, params: Params): Loaded<T> & { data: T | null } {
  const source = useSource();
  const stale = useContext(StaleContext);
  const q = useSuspenseQuery(dataQuery<T>(source, path, params));
  return { data: q.data.data, error: q.data.error, stale };
}

/** An answer only some views need, asked in the browser without holding up the page. */
export function useLazyData<T>(path: string | null, params: Params): Loaded<T> {
  const source = useSource();
  const q = useQuery({
    ...dataQuery<T>(source, path ?? "", params),
    enabled: path !== null,
    placeholderData: keepPreviousData,
  });
  return { data: q.data?.data ?? null, error: q.data?.error ?? null, stale: q.isPlaceholderData };
}

export type Section<T> = Loaded<T> & { gathering: boolean; missing: boolean };

export const GATHERING_POLL_MS = 5000;

/** What one answer says of a Section: its data; that the Site is still gathering it (a 202 `{ gathering: true }`); that the Report was written without it (`NOT_IN_REPORT`); or another error. */
export function sectionOf<T>(answer: Answer<T> | undefined): Omit<Section<T>, "stale"> {
  if (!answer) return { data: null, error: null, gathering: false, missing: false };
  if (answer.error !== null)
    return answer.error === NOT_IN_REPORT
      ? { data: null, error: null, gathering: false, missing: true }
      : { data: null, error: answer.error, gathering: false, missing: false };
  if (isGathering(answer.data)) return { data: null, error: null, gathering: true, missing: false };
  return { data: answer.data, error: null, gathering: false, missing: false };
}

/** One Report Section from the Data Source, suspending like `useData`, that never throws for what a Section may lack: `gathering` while the Site gathers it, asked again every few seconds until it is there, and `missing` when a Shared Report was written without it. */
export function useSection<T>(path: string, params: Params): Section<T> {
  const source = useSource();
  const stale = useContext(StaleContext);
  const q = useSuspenseQuery({
    ...dataQuery<T>(source, path, params),
    refetchInterval: (query) => (isGathering(query.state.data?.data) ? GATHERING_POLL_MS : false),
  });
  return { ...sectionOf(q.data), stale };
}

/** `useSection` without holding up the page: asked in the browser, not at all while `path` is null. */
export function useLazySection<T>(path: string | null, params: Params) {
  const source = useSource();
  const q = useQuery({
    ...dataQuery<T>(source, path ?? "", params),
    enabled: path !== null,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (isGathering(query.state.data?.data) ? GATHERING_POLL_MS : false),
  });
  const section = sectionOf(q.data);
  return { ...section, loading: path !== null && (q.isPending || section.gathering) };
}
