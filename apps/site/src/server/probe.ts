import "@tanstack/react-start/server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { Session } from "node:inspector/promises";

type Span = [kind: string, name: string, start: number, end: number];
type Store = { spans: Span[] };

const context = new AsyncLocalStorage<Store>();
const seen = new Set<string>();
const session = new Session();
session.connect();
const ready = session
  .post("Profiler.enable")
  .then(() => session.post("Profiler.setSamplingInterval", { interval: 250 }));
let profiling = false;

const g = globalThis as unknown as {
  __span?: (kind: string, name: string) => () => void;
};
g.__span = (kind, name) => {
  const store = context.getStore();
  if (!store) return () => undefined;
  const start = performance.now();
  return () => void store.spans.push([kind, name, start, performance.now()]);
};

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = typeof init?.body === "string" ? init.body.slice(0, 90) : "";
  const done = g.__span!(
    url.includes("/v1/") ? "engine" : "github",
    `${url.replace(/^https?:\/\/[^/]+/, "").slice(0, 70)} ${body.replace(/"pack":"[^"]*",?/, "")}`,
  );
  try {
    return await real(input, init);
  } finally {
    done();
  }
};

const round = (n: number) => Math.round(n * 10) / 10;

function union(spans: Span[]): number {
  let end = 0;
  let all = 0;
  for (const [, , a, b] of [...spans].sort((x, y) => x[2] - y[2])) {
    all += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return round(all);
}

type Node = { id: number; callFrame: { functionName: string; url: string } };
type Profile = { nodes: Node[]; samples?: number[]; timeDeltas?: number[] };

function summed(profile: Profile) {
  const node = new Map(profile.nodes.map((n) => [n.id, n]));
  const files = new Map<string, number>();
  const functions = new Map<string, number>();
  for (let i = 0; i < (profile.samples?.length ?? 0); i++) {
    const found = node.get(profile.samples![i]!)?.callFrame;
    if (!found) continue;
    const ms = (profile.timeDeltas?.[i] ?? 0) / 1000;
    const file = found.url.split("/").pop() || found.functionName || "native";
    const fn = `${found.functionName || "anonymous"}@${file}`;
    files.set(file, (files.get(file) ?? 0) + ms);
    functions.set(fn, (functions.get(fn) ?? 0) + ms);
  }
  const top = (of: Map<string, number>, n: number) =>
    [...of]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => `${k} ${round(v)}`);
  return { files: top(files, 14), functions: top(functions, 14) };
}

/** Logs where the time of the first request of each address goes. */
export async function probed(request: Request, answer: () => Promise<Response>): Promise<Response> {
  const url = new URL(request.url);
  const key = `${request.method} ${url.pathname}${url.search}`;
  const wanted =
    url.pathname.startsWith("/_serverFn/") ||
    url.pathname === "/mcp" ||
    (request.headers.get("accept") ?? "").startsWith("text/html");
  const told = url.pathname === "/mcp" ? (await request.clone().text()).slice(0, 120) : "";
  if (!wanted || profiling || seen.has(key + told)) return answer();
  seen.add(key + told);
  profiling = true;
  await ready;
  await session.post("Profiler.start");
  const store: Store = { spans: [] };
  const from = performance.now();
  const cpu = process.cpuUsage();
  let head = 0;
  const finish = () => {
    const total = performance.now() - from;
    const used = process.cpuUsage(cpu);
    void session.post("Profiler.stop").then(({ profile }) => {
      profiling = false;
      const of = (kind: string) => store.spans.filter((s) => s[0] === kind);
      const counted = (kind: string) => [
        of(kind).length,
        round(of(kind).reduce((n, s) => n + s[3] - s[2], 0)),
        union(of(kind)),
      ];
      const short = ([kind, name, a, b]: Span) =>
        `${kind} @${round(a - from)} +${round(b - a)} ${name.replace(/\s+/g, " ").slice(0, 130)}`;
      console.log(
        `PROBE ${JSON.stringify({
          key: key.slice(0, 200),
          told,
          total: round(total),
          head: round(head),
          cpu: round((used.user + used.system) / 1000),
          db: counted("db"),
          engine: counted("engine"),
          github: counted("github"),
          s3: counted("s3"),
          waiting: union(store.spans.filter((s) => s[0] !== "fn")),
          fns: of("fn")
            .sort((a, b) => a[2] - b[2])
            .map(short),
          slow: store.spans
            .filter((s) => s[0] !== "fn" && s[3] - s[2] > 3)
            .sort((a, b) => b[3] - b[2] - (a[3] - a[2]))
            .slice(0, 16)
            .map(short),
          ...summed(profile as Profile),
        })}`,
      );
    });
  };
  try {
    const response = await context.run(store, answer);
    head = performance.now() - from;
    if (!response.body) {
      finish();
      return response;
    }
    return new Response(response.body.pipeThrough(new TransformStream({ flush: finish })), response);
  } catch (e) {
    finish();
    throw e;
  }
}
