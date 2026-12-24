import "@tanstack/react-start/server-only";
import * as Sentry from "@sentry/tanstackstart-react";
import {
  hearChanges,
  holds,
  isHearing,
  Ledger,
  ledger,
  sealed,
  sha256,
  takesIn,
  within,
  type Changes,
} from "@commitscape/server";
import { isRouted } from "#/lib/access";
import { env } from "./env";
import { SiteError } from "./http";
import { Sized } from "./sized";

export const KEPT_MS = 60_000;
export const RESPONSE_BYTES = 96 * 1024 ** 2;
export const RESULT_BYTES = 32 * 1024 ** 2;
const REFUSED_MS = 10_000;
const REFUSED_MOST = 10_000;
const ONE_MOST = 8;

export type Held<T> = { value: T; made: Ledger; at: number; bytes: number };

/** Finished answers by key, within a budget of bytes. One is given again for a minute at most, and only while every row it was made from is as it was and nothing it was told by GitHub has run out; so whatever decided that somebody may read it is still so. The key says who asks. */
export class Shelf<T> {
  private readonly held: Sized<Held<T>>;
  private readonly most: number;
  private readonly making = new Map<string, Promise<unknown>>();
  private readonly refused = new Map<string, number>();
  constructor(budget: number) {
    this.held = new Sized<Held<T>>(budget, (h) => h.bytes);
    this.most = budget / ONE_MOST;
  }
  find(key: string): Held<T> | null {
    const had = this.held.get(key);
    if (!had) return null;
    if (had.at > Date.now() - KEPT_MS && holds(had.made)) return had;
    this.held.delete(key);
    return null;
  }
  /** The answer under a key, waited for when it is just being made for somebody who asks the same; null when there is none to give. */
  async coming(key: string): Promise<Held<T> | null> {
    const had = this.find(key);
    if (had) return had;
    const making = this.making.get(key);
    if (!making) return null;
    await making;
    return this.find(key);
  }
  /** Says that an answer is being made, for those who ask the same meanwhile to wait for; the returned function says it is done, kept or not. */
  starts(key: string): () => void {
    if (this.making.has(key) || (this.refused.get(key) ?? 0) > Date.now()) return () => undefined;
    let done = () => undefined as void;
    this.making.set(key, new Promise<void>((go) => (done = go)));
    return () => {
      this.making.delete(key);
      if (!this.held.peek(key)) {
        if (this.refused.size >= REFUSED_MOST) this.refused.clear();
        this.refused.set(key, Date.now() + REFUSED_MS);
      }
      done();
    };
  }
  put(key: string, value: T, bytes: number, at: number, made: Ledger): void {
    if (bytes > this.most || made.open > 0 || !holds(made)) return;
    this.held.set(key, { value, bytes, at, made: sealed(made) });
  }
  bytes(): number {
    return this.held.bytes();
  }
}

const isAnswer = (e: unknown) => e instanceof SiteError && e.status < 500 && e.status !== 429;

/** Gives the answer kept under a key, or makes it and keeps it: what `size` says it weighs, null for one not to keep. Whatever it was made from counts for the answer being made with it, and `again` runs what is to be done each time it is given. */
export async function kept<T>(
  shelf: Shelf<T>,
  key: string,
  size: (value: T) => number | null,
  run: () => Promise<T>,
  again: (had: Held<T>) => void = () => undefined,
): Promise<T> {
  if (!isHearing()) return run();
  const had = await shelf.coming(key);
  if (had) {
    takesIn(had.made);
    again(had);
    return had.value;
  }
  const on = ledger();
  const own = new Ledger();
  const done = shelf.starts(key);
  const at = Date.now();
  if (on) on.open += 1;
  try {
    const value = await within(own, run);
    const bytes = size(value);
    if (bytes !== null) shelf.put(key, value, bytes, at, own);
    return value;
  } catch (e) {
    if (!isAnswer(e)) own.spoiled = true;
    throw e;
  } finally {
    if (on) on.open -= 1;
    takesIn(own);
    done();
  }
}

const SAMPLE = 32;

/** About how many bytes a value takes in memory; long lists are measured by their first few. */
export function weigh(value: unknown): number {
  if (typeof value === "string") return 16 + value.length;
  if (value === null || typeof value !== "object") return 8;
  if (value instanceof Uint8Array) return value.byteLength;
  if (Array.isArray(value)) {
    let some = 0;
    const n = Math.min(value.length, SAMPLE);
    for (let i = 0; i < n; i++) some += weigh(value[i]);
    return 16 + 8 * value.length + (n === 0 ? 0 : Math.round((some / n) * value.length));
  }
  let all = 32;
  for (const one of Object.values(value)) all += 8 + weigh(one);
  return all;
}

const WHO = ["authorization", "origin", "host", "dnt", "sec-gpc", env.COUNTRY_HEADER];
const HOW = ["accept", "accept-encoding", "if-none-match", "x-tsr-serverfn", "sec-fetch-site"];
const COUNTING = /^(?:ph_|__ph)/;

const cookiesOf = (request: Request) =>
  (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c !== "" && !COUNTING.test(c));

const said = (request: Request, names: readonly string[]) =>
  names.map((n) => request.headers.get(n) ?? "");

const askers = new WeakMap<Request, string>();

/** Who a request is from, for the key of an answer kept for them alone: every cookie but PostHog's own, the token it carries, and the rest an answer may depend on whoever asks. */
export function askerOf(request: Request): string {
  let who = askers.get(request);
  if (who === undefined)
    askers.set(
      request,
      (who = sha256(JSON.stringify([cookiesOf(request), said(request, WHO)]))),
    );
  return who;
}

const KEPT_API = /^\/api\/(?:cards|reports|copies|work|feeds)\//;
const CARDS = "/api/cards/";
const NOT_PAGES = /^\/(?:api|ingest|mcp)(?:\/|$)/i;

/** The key a request's answer is kept under, or null for one never kept: only reading pages, Report answers, server functions and Cards is, and a Card, the same for everyone, is kept once. */
export function keyOfRequest(request: Request, fnBase: string): string | null {
  if (request.method !== "GET") return null;
  const { pathname, search } = new URL(request.url);
  const page = !NOT_PAGES.test(pathname) && isRouted(pathname);
  if (!page && !pathname.startsWith(fnBase) && !KEPT_API.test(pathname)) return null;
  const who = pathname.startsWith(CARDS) ? "anyone" : askerOf(request);
  return sha256(JSON.stringify([pathname, search, who, said(request, HOW)]));
}

type Sent = { status: number; headers: [string, string][]; body: Uint8Array | null; head: number };

const responses = new Shelf<Sent>(RESPONSE_BYTES);
const results = new Shelf<{ result: unknown }>(RESULT_BYTES);

const HEAD = Buffer.from("<head>");
const KEPT_STATUS = new Set([200, 302, 303, 307, 308]);

const isPage = (headers: Headers) => headers.get("content-type")?.startsWith("text/html") === true;

function give({ value, made }: Held<Sent>, request: Request): Response {
  for (const effect of made.effects) effect(request);
  const tags = value.head < 0 ? "" : Sentry.getTraceMetaTags();
  const body =
    tags && value.body
      ? Buffer.concat([
          value.body.subarray(0, value.head),
          Buffer.from(tags),
          value.body.subarray(value.head),
        ])
      : value.body;
  return new Response(body as BodyInit | null, { status: value.status, headers: value.headers });
}

/** The kept answer to a request, for the one who asks alone; null when there is none and it is to be made. */
export async function keptResponse(request: Request, fnBase: string): Promise<Response | null> {
  const key = isHearing() ? keyOfRequest(request, fnBase) : null;
  const had = key ? await responses.coming(key) : null;
  return had && give(had, request);
}

function passedOn(
  body: ReadableStream<Uint8Array>,
  own: Ledger,
  whole: (chunks: Uint8Array[] | null) => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let gone = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      void within(own, async () => {
        const chunks: Uint8Array[] = [];
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (gone) return;
            if (done) break;
            chunks.push(value);
            controller.enqueue(value);
          }
          whole(chunks);
          controller.close();
        } catch (e) {
          whole(null);
          if (!gone) controller.error(e);
        }
      });
    },
    async cancel(reason) {
      gone = true;
      whole(null);
      await reader.cancel(reason);
    },
  });
}

/** Answers a request and keeps the answer with all it was made from: a page is passed on as it is drawn, anything else once it is whole. A request that changed something is answered when the change is heard, so the one who made it never reads what was kept before it. */
export async function keeping(
  request: Request,
  fnBase: string,
  answer: () => Promise<Response>,
): Promise<Response> {
  const own = new Ledger();
  const key = isHearing() ? keyOfRequest(request, fnBase) : null;
  const done = key ? responses.starts(key) : () => undefined;
  const at = Date.now();
  let passed = false;
  try {
    const response = await within(own, answer);
    if (own.wrote) await changes()?.caughtUp();
    takesIn(own);
    if (!key || !KEPT_STATUS.has(response.status) || response.headers.has("set-cookie"))
      return response;
    const headers = [...response.headers];
    const keep = (body: Uint8Array | null, head = -1) =>
      responses.put(
        key,
        { status: response.status, headers, body, head },
        (body?.byteLength ?? 0) + 2048,
        at,
        own,
      );
    if (!response.body) {
      keep(null);
      return response;
    }
    if (!isPage(response.headers)) {
      const body = new Uint8Array(await response.arrayBuffer());
      keep(body);
      return new Response(body, { status: response.status, headers });
    }
    passed = true;
    const body = passedOn(response.body, own, (chunks) => {
      if (chunks) {
        const all = Buffer.concat(chunks);
        const head = all.indexOf(HEAD);
        keep(all, head < 0 ? -1 : head + HEAD.length);
      }
      done();
    });
    return new Response(body, { status: response.status, headers });
  } finally {
    if (!passed) done();
  }
}

/** What a server function that reads answers, kept for the one who asks alone, so the pages they open one after another read it once. */
export async function keptResult<R extends object>(
  request: Request,
  name: string,
  data: unknown,
  run: () => Promise<R>,
): Promise<R> {
  const key = `${name}\n${JSON.stringify(data) ?? ""}\n${askerOf(request)}`;
  return (await kept(
    results,
    key,
    ({ result }) => (result instanceof Response ? null : 2 * weigh(result) + key.length),
    async () => ({ result: ((await run()) as { result?: unknown }).result }),
    ({ made }) => {
      for (const effect of made.effects) effect(request);
    },
  )) as unknown as R;
}

const CALL_BYTES = 64 * 1024;
const CALLED = new Set(["tools/call", "tools/list"]);

const calls = new Shelf<string | null>(RESULT_BYTES);

type Call = { id: string | number; method: string; params?: unknown };

function callIn(text: string): Call | null {
  try {
    const { id, method, params } = JSON.parse(text) as Partial<Call>;
    return (typeof id === "string" || typeof id === "number") && CALLED.has(method ?? "")
      ? { id, method: method ?? "", params }
      : null;
  } catch {
    return null;
  }
}

/** Whether a request is one an MCP client sends. */
export const isCall = (request: Request): boolean =>
  request.method === "POST" && new URL(request.url).pathname === "/mcp";

/** Answers an MCP client's call of a tool, kept for the token it sends alone and given again under the id of each call; one that failed is not kept. */
export async function keptCall(
  request: Request,
  handle: () => Promise<Response>,
): Promise<Response> {
  const bytes = Number(request.headers.get("content-length") ?? Number.NaN);
  const call =
    isHearing() && bytes <= CALL_BYTES ? callIn(await request.clone().text()) : null;
  if (!call) return handle();
  const key = sha256(
    JSON.stringify([
      call.method,
      call.params,
      askerOf(request),
      said(request, ["accept", "content-type", "mcp-protocol-version"]),
    ]),
  );
  const made: { response?: Response } = {};
  const result = await kept(
    calls,
    key,
    (text) => text && 2 * text.length,
    async () => {
      const response = await handle();
      made.response = response;
      if (response.status !== 200) return null;
      const { result: one } = (await response.clone().json()) as { result?: { isError?: boolean } };
      return one && !one.isError ? JSON.stringify(one) : null;
    },
  );
  return (
    made.response ??
    new Response(`{"result":${result},"jsonrpc":"2.0","id":${JSON.stringify(call.id)}}`, {
      headers: { "content-type": "application/json" },
    })
  );
}

const running = globalThis as { commitscapeChanges?: Changes };

const changes = () => running.commitscapeChanges;

/** Listens for changes to the tables, once per process and in the built Site only; until it hears them nothing is kept. */
export function listenForChanges(url: string): void {
  if (import.meta.env.PROD) running.commitscapeChanges ??= hearChanges(url);
}
