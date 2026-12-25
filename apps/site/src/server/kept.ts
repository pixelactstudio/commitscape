import "@tanstack/react-start/server-only";
import * as Sentry from "@sentry/tanstackstart-react";
import {
  hearChanges,
  isHearing,
  Ledger,
  sealed,
  sha256,
  takesIn,
  within,
  type Changes,
} from "@commitscape/server";
import { isRouted } from "#/lib/access";
import { env } from "./env";
import { kept, RESULT_BYTES, Shelf, weigh, type Held } from "./shelf";

export const RESPONSE_BYTES = 96 * 1024 ** 2;

/** How long a drawn page is given again, in milliseconds: less than the half minute after which a browser asks again for what a page brought it. */
export const PAGE_MS = 25_000;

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
    askers.set(request, (who = sha256(JSON.stringify([cookiesOf(request), said(request, WHO)]))));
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

const OF_ITS_DRAWING = "x-render-ms";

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

/** The kept answer to a request, for the one who asks alone; null when there is none. */
export async function keptResponse(request: Request, fnBase: string): Promise<Response | null> {
  const key = isHearing() ? keyOfRequest(request, fnBase) : null;
  const had = key ? responses.find(key) : null;
  return had && give(had, request);
}

function passedOn(
  body: ReadableStream<Uint8Array>,
  own: Ledger,
  whole: (chunks: Uint8Array[] | null | undefined) => void,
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
          if (gone) return;
          whole(null);
          controller.error(e);
        }
      });
    },
    async cancel(reason) {
      gone = true;
      whole(undefined);
      await reader.cancel(reason);
    },
  });
}

/** Answers a request and keeps the answer with all it was made from: a page is passed on as it is drawn, anything else once it is whole. One is made at a time for a key, and shared with those who waited for it even when it is not kept. A redirect is decided by what was waited for, so what is still being read beside it does not stop it being kept. A request that changed something is answered when the change is heard, so the one who made it never reads what was kept before it. */
export async function keeping(
  request: Request,
  fnBase: string,
  answer: () => Promise<Response>,
): Promise<Response> {
  const key = isHearing() ? keyOfRequest(request, fnBase) : null;
  const turn = key ? await responses.turn(key) : () => undefined;
  if (typeof turn !== "function") return give(turn, request);
  const own = new Ledger();
  const at = Date.now();
  let made: Held<Sent> | null = null;
  let passed = false;
  try {
    const response = await within(own, answer);
    if (own.wrote) await changes()?.caughtUp();
    takesIn(own);
    if (response.status >= 300) own.open = 0;
    if (!key || !KEPT_STATUS.has(response.status) || response.headers.has("set-cookie"))
      return response;
    const headers = [...response.headers];
    const keep = (body: Uint8Array | null, head = -1): Held<Sent> => {
      const value = {
        status: response.status,
        headers: headers.filter(([name]) => name !== OF_ITS_DRAWING),
        body,
        head,
      };
      const bytes = (body?.byteLength ?? 0) + 2048;
      responses.put(key, value, bytes, at, own);
      return { value, bytes, at, made: sealed(own) };
    };
    if (!response.body) {
      made = keep(null);
      return response;
    }
    if (!isPage(response.headers)) {
      const body = new Uint8Array(await response.arrayBuffer());
      made = keep(body);
      return new Response(body, { status: response.status, headers });
    }
    passed = true;
    const body = passedOn(response.body, own, (chunks) => {
      if (!chunks) return turn(chunks);
      const all = Buffer.concat(chunks);
      const head = all.indexOf(HEAD);
      own.until = Math.min(own.until, at + PAGE_MS);
      turn(keep(all, head < 0 ? -1 : head + HEAD.length));
    });
    return new Response(body, { status: response.status, headers });
  } finally {
    if (!passed) turn(made);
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
  const call = isHearing() && bytes <= CALL_BYTES ? callIn(await request.clone().text()) : null;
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
    (text) => (text === null ? null : 2 * text.length),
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
