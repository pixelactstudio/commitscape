import { createContext, useContext } from "react";
import {
  keepPreviousData,
  useQuery,
  useSuspenseQuery,
  type QueryClient,
} from "@tanstack/react-query";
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

/** The TanStack Query options for one answer, shared by loaders and screens; a missing answer is a value, not a throw. Its `meta` says where a browser can read it again. */
export function dataQuery<T>(source: DataSource, path: string, params: Params) {
  return {
    queryKey: ["report", source.id, key(path, params)] as const,
    ...(source.href ? { meta: { href: source.href(path, params) } } : {}),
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

/** What a view needs of a large answer: `of` makes it from the whole one. */
export type Brief<T, B> = {
  readonly name: string;
  readonly path: string;
  readonly of: (whole: T) => B | Promise<B>;
};

/** One answer a screen asks for, or the brief of one, and its params. */
export type Asked = readonly [string | Brief<never, unknown>, Params];

/** The TanStack Query options for a brief of one answer. The server sends it in place of the whole answer; a browser makes it from the whole one, which it keeps. */
export function briefQuery<T, B>(source: DataSource, brief: Brief<T, B>, params: Params) {
  const whole = dataQuery<T>(source, brief.path, params);
  return {
    queryKey: [...whole.queryKey, brief.name] as const,
    queryFn: async ({ client }: { client: QueryClient }): Promise<Answer<B>> => {
      const held = client.getQueryData<Answer<T>>(whole.queryKey);
      const { data, error } =
        typeof window === "undefined"
          ? await whole.queryFn()
          : await client.fetchQuery({ ...whole, ...(isGathering(held?.data) && { staleTime: 0 }) });
      if (error !== null) return { data: null, error };
      return {
        data: isGathering(data) ? (data as unknown as B) : await brief.of(data as T),
        error,
      };
    },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
    ...keptFor(),
  };
}

/** Asks one answer ahead, or the brief of one, with its params; an answer already there is not asked again. */
export const askAhead = (
  client: QueryClient,
  source: DataSource,
  [asked, params]: Asked,
): Promise<void> =>
  typeof asked === "string"
    ? client.prefetchQuery(dataQuery(source, asked, params))
    : client.prefetchQuery(briefQuery(source, asked, params));

/** One answer from the Data Source; suspends until it is there, so the server draws it and streams it in. */
export function useData<T>(path: string, params: Params): Loaded<T> & { data: T | null } {
  const source = useSource();
  const stale = useContext(StaleContext);
  const q = useSuspenseQuery(dataQuery<T>(source, path, params));
  return { data: q.data.data, error: q.data.error, stale };
}

/** A brief of one answer; suspends until it is there. */
export function useBrief<T, B>(brief: Brief<T, B>, params: Params): Loaded<B> {
  const source = useSource();
  const stale = useContext(StaleContext);
  const q = useSuspenseQuery(briefQuery(source, brief, params));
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

/** `useBrief` without holding up the page, with what a Section may lack; not asked while `params` is null. */
export function useLazyBrief<T, B>(brief: Brief<T, B>, params: Params | null) {
  const source = useSource();
  const q = useQuery({
    ...briefQuery(source, brief, params ?? {}),
    enabled: params !== null,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (isGathering(query.state.data?.data) ? GATHERING_POLL_MS : false),
  });
  const section = sectionOf(q.data);
  return { ...section, loading: params !== null && (q.isPending || section.gathering) };
}
