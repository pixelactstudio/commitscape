import { askedOf, askOf, limited, withoutList } from "./asked";
import { listPager, type CommitPage, type CommitQuery, type Finder } from "./commits";
import type { CommitList, Meta } from "./types";

export type Params = Record<string, string | number | null | undefined>;

export type Report = {
  meta: Meta;
  data: Record<string, unknown>;
};

export interface DataSource {
  readonly id: string;
  readonly meta: Meta;
  readonly ranges?: boolean;
  readonly atlas?: string;
  readonly folders?: boolean;
  /** Where a browser reads one answer as JSON, when it can be read by an address of its own. */
  href?(path: string, params?: Params): string;
  get<T>(path: string, params?: Params): Promise<T>;
  commits(query: CommitQuery, cursor?: string): Promise<CommitPage>;
}

export const COMMIT_LIST_KEY = "/api/commits?";

export const OVERVIEW_TOP = 8;

export const RANKING_LIMIT = 1000;

export function key(path: string, params: Params = {}): string {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
  return `${path}?${query}`;
}

export const NOT_IN_REPORT = "This Report was written without it.";

/** A whole Report in memory as a Data Source; its Commit List is searched by `finder`, on this thread when there is none. */
export function reportSource(
  report: Report,
  id: string,
  finder?: (list: CommitList) => Finder,
): DataSource {
  let pager: ReturnType<typeof listPager> | null = null;
  return {
    id,
    meta: report.meta,
    async get<T>(path: string, params: Params = {}) {
      const found = report.data[key(path, withoutList(askedOf(params)))];
      if (found === undefined) throw new Error(NOT_IN_REPORT);
      return limited(path, askOf(params), found) as T;
    },
    async commits(query, cursor) {
      if (!pager) {
        const list = report.data[COMMIT_LIST_KEY] as CommitList | undefined;
        if (!list) throw new Error(NOT_IN_REPORT);
        pager = listPager(list, finder?.(list), report.meta.offset);
      }
      return pager(query, cursor);
    },
  };
}

function gzipped(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Reads a Report's bytes, gzipped or not. */
export async function readReport(bytes: Uint8Array): Promise<Report> {
  const plain = gzipped(bytes) ? await gunzip(bytes) : bytes;
  return JSON.parse(new TextDecoder().decode(plain)) as Report;
}
