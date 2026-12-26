import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { Agent, createServer, request } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { chromium, devices, type BrowserContext, type Page } from "@playwright/test";
import { symmetricEncrypt } from "better-auth/crypto";
import pg from "pg";
import { signInAs } from "./accounts.ts";
import { REMOTES } from "./github.ts";

type Json = Record<string, unknown>;
type Got = { ms: number; first: number; status: number; bytes: number; body: Buffer };

const root = resolve(import.meta.dirname, "../../..");
const port = Number(process.env.SITE_PORT ?? 8790);
const site = `http://127.0.0.1:${port}`;
const out = process.env.PERF_OUT ?? join(root, "target/perf");
const log = process.env.PERF_LOG ?? join(out, "stack.log");
const RUNS = Number(process.env.PERF_RUNS ?? 12);
const BEHIND = Number(process.env.PERF_BEHIND ?? 100);
const repos = Object.keys(REMOTES);
const ONLY = process.env.PERF_ONLY ? process.env.PERF_ONLY.split(",") : null;
const wanted = (name: string) => !ONLY || ONLY.includes(name);
const agent = new Agent({ keepAlive: true });
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const at = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0;
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function add(area: string, op: string, row: Json): void {
  appendFileSync(join(out, "stack.jsonl"), `${JSON.stringify({ area, op, ...row })}\n`);
  console.log(`${area.padEnd(10)} ${op.padEnd(52)} ${JSON.stringify(row).slice(0, 260)}`);
}

async function phase<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const from = Date.now() / 1000;
  try {
    return await fn();
  } finally {
    appendFileSync(
      join(out, "phases.jsonl"),
      `${JSON.stringify({ phase: name, from, to: Date.now() / 1000 })}\n`,
    );
  }
}

const { databaseUrl, builderEnv } = JSON.parse(
  readFileSync(join(root, "target/site-e2e-env.json"), "utf8"),
) as { databaseUrl: string; builderEnv: Record<string, string> };
const db = new pg.Client(databaseUrl);
await db.connect();
await db.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");
const rows = async (text: string, values: unknown[] = []) =>
  (await db.query(text, values)).rows as Json[];
const one = async (text: string, values: unknown[] = []) => (await rows(text, values))[0] ?? {};

const OURS = `dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND query NOT ILIKE '%pgboss%' AND query NOT ILIKE '%pg_stat%' AND query NOT ILIKE '%pg_database%'`;

async function cookieOf(login: string): Promise<string> {
  let cookie = "";
  await signInAs(
    {
      addCookies: async (all: { name: string; value: string }[]) => {
        cookie = all.map((c) => `${c.name}=${c.value}`).join("; ");
      },
    } as unknown as BrowserContext,
    login,
  );
  return cookie;
}

const cookie = await cookieOf("alice");

function ask(
  path: string,
  how: { method?: string; headers?: Record<string, string>; body?: string; base?: string } = {},
): Promise<Got> {
  return new Promise((done, fail) => {
    const started = performance.now();
    const r = request(
      new URL(path, how.base ?? site),
      {
        method: how.method ?? "GET",
        agent,
        timeout: 180_000,
        headers: {
          cookie,
          "accept-encoding": "gzip, br",
          origin: site,
          ...how.headers,
          ...(how.body ? { "content-length": String(Buffer.byteLength(how.body)) } : {}),
        },
      },
      (res) => {
        const first = performance.now() - started;
        const parts: Buffer[] = [];
        res.on("data", (d: Buffer) => parts.push(d));
        res.on("error", fail);
        res.on("end", () => {
          const body = Buffer.concat(parts);
          done({
            ms: performance.now() - started,
            first,
            status: res.statusCode ?? 0,
            bytes: body.length,
            body,
          });
        });
      },
    );
    r.on("error", fail);
    r.on("timeout", () => r.destroy(new Error("no answer in 180 s")));
    r.end(how.body);
  });
}

async function measure(
  area: string,
  op: string,
  call: () => Promise<Got>,
  runs = RUNS,
  extra: Json = {},
): Promise<Got | null> {
  await rows("DELETE FROM rate_limits");
  try {
    await rows("SELECT pg_stat_statements_reset()");
    const first = await call();
    const cold = await one(
      `SELECT coalesce(sum(calls), 0)::int AS calls, coalesce(sum(total_exec_time), 0)::float AS ms FROM pg_stat_statements WHERE ${OURS}`,
    );
    await rows("SELECT pg_stat_statements_reset()");
    const again: Got[] = [];
    for (let i = 1; i < runs; i++) again.push(await call());
    const n = Math.max(1, again.length);
    const warm = await one(
      `SELECT coalesce(sum(calls), 0)::int AS calls, coalesce(sum(total_exec_time), 0)::float AS ms FROM pg_stat_statements WHERE ${OURS}`,
    );
    const slow = await one(
      `SELECT left(regexp_replace(query, '\\s+', ' ', 'g'), 220) AS query, mean_exec_time AS ms, calls::int AS calls FROM pg_stat_statements WHERE ${OURS} ORDER BY total_exec_time DESC LIMIT 1`,
    );
    const times = again.length ? again : [first];
    add(area, op, {
      status: first.status,
      first_ms: round(first.ms),
      p50_ms: round(
        at(
          times.map((g) => g.ms),
          0.5,
        ),
      ),
      p95_ms: round(
        at(
          times.map((g) => g.ms),
          0.95,
        ),
      ),
      ttfb_ms: round(
        at(
          times.map((g) => g.first),
          0.5,
        ),
      ),
      bytes: first.bytes,
      queries_first: cold.calls,
      db_first_ms: round(Number(cold.ms)),
      queries: round(Number(warm.calls) / n, 1),
      db_ms: round(Number(warm.ms) / n),
      ...(slow.query ? { slowest: slow.query, slowest_ms: round(Number(slow.ms)) } : {}),
      ...(first.status >= 400 || (area === "function" && first.bytes < 260)
        ? {
            error: first.body
              .toString("utf8")
              .replace(/[^\x20-\x7e]/g, "")
              .slice(0, 200),
          }
        : {}),
      ...extra,
    });
    return first;
  } catch (e) {
    add(area, op, { failed: (e as Error).message, ...extra });
    return null;
  }
}

const store = join(root, "node_modules/.pnpm");
const seroval = createRequire(
  join(store, readdirSync(store).find((d) => /^seroval@\d/.test(d)) ?? "", "node_modules/x.js"),
)("seroval") as {
  toJSONAsync: (value: unknown) => Promise<unknown>;
  fromCrossJSON: (value: unknown, how: { refs: Map<number, unknown> }) => unknown;
};

const FUNCTIONS = new Map<string, string>();
function readFunctions(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") readFunctions(path);
    } else if (entry.name.endsWith(".mjs"))
      for (const m of readFileSync(path, "utf8").matchAll(
        /id:\s*"([0-9a-f]{40,})",\s*name:\s*"(\w+)"/g,
      ))
        FUNCTIONS.set(m[2] ?? "", m[1] ?? "");
  }
}
readFunctions(join(root, "apps/site/.output/server"));
const nameOf = new Map([...FUNCTIONS].map(([name, id]) => [id, name]));

async function call(name: string, method: string, data?: unknown, as = cookie): Promise<Got> {
  const id = FUNCTIONS.get(name);
  if (!id) throw new Error("not in the built Site");
  const payload = data === undefined ? null : JSON.stringify(await seroval.toJSONAsync({ data }));
  const headers = {
    "x-tsr-serverfn": "true",
    accept: "application/x-tss-framed, application/x-ndjson, application/json",
    "sec-fetch-site": "same-origin",
    cookie: as,
  };
  return method === "GET"
    ? ask(`/_serverFn/${id}${payload ? `?payload=${encodeURIComponent(payload)}` : ""}`, {
        headers,
      })
    : ask(`/_serverFn/${id}`, {
        method,
        headers: payload ? { ...headers, "content-type": "application/json" } : headers,
        ...(payload ? { body: payload } : {}),
      });
}

const QUEUES = [
  "builds",
  "builds-large",
  "surviving-by-people",
  "pulls-by-repo",
  "atlases",
  "gather-by-repo",
];

async function settled(id: string, since: number, minutes: number): Promise<Json> {
  const until = Date.now() + minutes * 60_000;
  for (;;) {
    const [asked] = await rows(
      "SELECT * FROM builds WHERE repo_id = $1 AND requested_at >= $2 ORDER BY requested_at LIMIT 1",
      [id, since],
    );
    if (asked && ["done", "failed"].includes(String(asked.state))) return asked;
    if (Date.now() > until) return { state: "not finished", ...asked };
    await sleep(200);
  }
}

async function idle(minutes: number): Promise<void> {
  const until = Date.now() + minutes * 60_000;
  while (Date.now() < until) {
    const { n } = await one(
      "SELECT count(*)::int AS n FROM pgboss.job WHERE state IN ('created', 'retry', 'active') AND start_after <= now() AND name = ANY($1)",
      [QUEUES],
    );
    if (Number(n) === 0) return;
    await sleep(1000);
  }
  console.log("the queues were still busy");
}

let logged = 0;
function steps(id: string): Json {
  const text = readFileSync(log, "utf8");
  const lines = text.slice(logged).split("\n");
  logged = text.length;
  const said = lines.filter((l) => l.includes(id) || / steps: /.test(l));
  const phases: Record<string, number> = {};
  for (const l of said.filter((x) => / steps: /.test(x)))
    for (const m of (l.split(" steps: ")[1] ?? "").matchAll(/([a-z ]+?) ([\d.]+) s(?:,|$)/g))
      phases[(m[1] ?? "").trim()] = Number(m[2]);
  return { phases, said: said.map((l) => l.slice(0, 300)) };
}

async function buildOnce(id: string, op: string, minutes: number): Promise<void> {
  const [owner = "", repo = ""] = id.split("/");
  await rows("DELETE FROM rate_limits");
  await rows("SELECT pg_stat_statements_reset()");
  const since = Math.floor(Date.now() / 1000);
  const started = performance.now();
  const asked = await phase(`${op}: ${id}`, async () => {
    const first = await call("startBuild", "POST", { owner, repo });
    let seen: number | null = null;
    const watching = (async () => {
      while (seen === null && performance.now() - started < minutes * 60_000) {
        const row = await one("SELECT report_at FROM repositories WHERE id = $1", [id]);
        if (Number(row.report_at ?? 0) >= since) seen = performance.now() - started;
        await sleep(100);
      }
    })();
    const last = await settled(id, since, minutes);
    const done = performance.now() - started;
    seen ??= -1;
    await watching;
    return { first, last, done, seen };
  });
  await phase(`${op}, work after: ${id}`, () => idle(op === "cold Build" ? 12 : 3));
  const everything = performance.now() - started;
  add("builder", op, {
    repo: id,
    asked_status: asked.first.status,
    asked_ms: round(asked.first.ms),
    state: asked.last.state,
    reason: asked.last.reason ?? null,
    detail: asked.last.detail ?? null,
    first_report_s: round(asked.seen / 1000),
    done_s: round(asked.done / 1000),
    all_queues_empty_s: round(everything / 1000),
    ...steps(id),
  });
  for (const q of await rows(
    `SELECT left(regexp_replace(query, '\\s+', ' ', 'g'), 220) AS query, calls::int AS calls, round(total_exec_time::numeric, 1)::float AS total_ms, round(mean_exec_time::numeric, 2)::float AS mean_ms, rows::int AS rows FROM pg_stat_statements WHERE ${OURS} ORDER BY total_exec_time DESC LIMIT 12`,
  ))
    add("build-sql", String(q.query), { ...q, query: undefined, repo: id, build: op });
}

async function boots(): Promise<void> {
  const times: number[] = [];
  let memory = 0;
  for (let i = 0; i < 5; i++) {
    const started = performance.now();
    const child = spawn(process.execPath, [join(root, "apps/site/.output/server/index.mjs")], {
      stdio: "ignore",
      env: {
        ...process.env,
        ...builderEnv,
        PORT: String(port + 9),
        HOST: "127.0.0.1",
        BETTER_AUTH_URL: site,
        BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e",
        ENGINE_URL: `http://127.0.0.1:${port + 2}`,
        ENGINE_TOKEN: "e2e-engine-token",
      },
    });
    for (;;) {
      const got = await ask("/api/health", { base: `http://127.0.0.1:${port + 9}` }).catch(
        () => null,
      );
      if (got?.status === 200) break;
      if (performance.now() - started > 60_000) break;
      await sleep(5);
    }
    times.push(round(performance.now() - started));
    const status = readFileSync(`/proc/${child.pid}/status`, "utf8");
    memory = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
    child.kill("SIGKILL");
    await sleep(100);
  }
  add("site", "start to first healthy answer", {
    p50_ms: at(times, 0.5),
    wall_ms: times,
    rss_mb: round(memory, 1),
  });
}

type Known = {
  id: string;
  owner: string;
  repo: string;
  file: string;
  folder: string;
  person: number;
  people: number[];
  sha: string;
  tag: string;
  pull: number;
  issue: number;
  branch: string;
  blob: string;
  login: string;
};

const json = (g: Got | null): Json => {
  try {
    return JSON.parse(g?.body.toString("utf8") ?? "{}") as Json;
  } catch {
    return {};
  }
};
const plain = { headers: { "accept-encoding": "identity" } };

async function knownOf(id: string): Promise<Known> {
  const [owner = "", repo = ""] = id.split("/");
  const answer = async (path: string) =>
    json(await ask(`/api/reports/${id}/answer?path=${path}`, plain));
  const people = ((await answer("/api/people&window=all")).people ?? []) as {
    person: { id: number; login?: string };
  }[];
  const dir = REMOTES[id] ?? "";
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  const files = git("log", "-300", "--format=", "--name-only").split("\n").filter(Boolean);
  const counts = new Map<string, number>();
  for (const f of files) if (f.includes("/")) counts.set(f, (counts.get(f) ?? 0) + 1);
  const alive = new Set(git("ls-tree", "-r", "--name-only", "HEAD").split("\n"));
  const file =
    [...counts].sort((a, b) => b[1] - a[1]).find(([f]) => alive.has(f))?.[0] ?? "README.md";
  const pull = await one(
    "SELECT number FROM pull_requests WHERE repo_id = $1 ORDER BY number DESC LIMIT 1",
    [id],
  ).catch(() => ({}) as Json);
  const issue = await one("SELECT number FROM issues WHERE repo_id = $1 LIMIT 1", [id]).catch(
    () => ({}) as Json,
  );
  return {
    id,
    owner,
    repo,
    file,
    folder: `${file.slice(0, file.lastIndexOf("/"))}/`,
    people: people.slice(0, 2).map((p) => p.person.id),
    person: people[0]?.person.id ?? 0,
    login: people.find((p) => p.person.login)?.person.login ?? "alice",
    sha: git("rev-parse", "HEAD"),
    tag: git("tag", "--sort=-creatordate").split("\n")[0] ?? "",
    branch:
      git("for-each-ref", "--count=2", "--format=%(refname:short)", "refs/heads")
        .split("\n")
        .at(-1) ?? "main",
    blob: git("rev-parse", `HEAD:${file}`),
    pull: Number(pull.number ?? 1),
    issue: Number(issue.number ?? 1),
  };
}

const WORK = { login: "alice", from: "2026-08-01", to: "2026-08-31" };

const screensOf = (k: Known): [string, string][] => [
  ["overview", ""],
  ["terrain", "screen=universe"],
  ["people", "screen=people"],
  ["people, all", "screen=people&view=all"],
  ["one person", `screen=people&id=${k.person}`],
  ["activity", "screen=activity"],
  ["pull requests", "screen=pulls"],
  ["pull requests, merged", "screen=pulls&state=merged"],
  ["pull requests, time", "screen=pulls&tab=time"],
  ["one pull request", `screen=pulls&pr=${k.pull}`],
  ["commits", "screen=commits"],
  ["one commit", `screen=commits&sha=${k.sha}`],
  ["branches", "screen=branches"],
  ["releases", "screen=releases"],
  ["one release", `screen=releases&tag=${encodeURIComponent(k.tag)}`],
  ["files", "screen=code"],
  ["one file", `code=${encodeURIComponent(k.file)}`],
  ["one folder", `code=${encodeURIComponent(k.folder)}`],
  ["risk", "screen=risk"],
  ["risk, all time", "screen=risk&window=all"],
  ["dependencies", "screen=deps"],
  ["vitals", "screen=vitals"],
  ["digest", "screen=digest"],
  ["issues", "screen=issues&window=all"],
];

const PAGES: [string, string][] = [
  ["home", "/dashboard"],
  ["repositories", "/repositories"],
  ["settings", "/me"],
  ["profile", "/u/alice"],
  ["person in a repository", "/u/alice/acme/ownership"],
  ["versus", "/vs/alice/bob"],
  ["versus start", "/vs"],
  ["proof of work", `/u/alice/work?from=${WORK.from}&to=${WORK.to}`],
  ["cards", "/u/alice/cards"],
  ["organisation", "/org/acme"],
  [
    "compare",
    `/compare?repos=${repos.slice(0, 2).join(",")}${repos.length < 2 ? ",acme/ownership" : ""}`,
  ],
  ["you", "/you"],
  ["monday", "/monday"],
  ["welcome", "/welcome"],
  ["privacy", "/privacy"],
  ["sign in", "/sign-in"],
  ["not found", "/nothing/at/this/address"],
];

const get = (path: string) => () => ask(path);

async function pages(k: Known | null): Promise<void> {
  const list: [string, string][] = k
    ? screensOf(k).map(([name, query]) => [name, `/gh/${k.id}${query ? `?${query}` : ""}`])
    : PAGES;
  for (const [name, path] of list)
    await measure("page", name, () => ask(path, { headers: { accept: "text/html" } }), RUNS, {
      repo: k?.id ?? null,
    });
}

async function reports(k: Known): Promise<void> {
  const about = { repo: k.id };
  const catalog = json(await ask("/api/reports/catalog", plain)) as {
    answers?: { path: string; window: boolean; params: { name: string; required: boolean }[] }[];
  };
  const given: Record<string, string> = {
    id: String(k.person),
    ids: k.people.join(","),
    person: String(k.person),
    path: k.file,
    sha: k.sha,
    tag: k.tag,
    owners: "* @alice\n",
  };
  for (const a of catalog.answers ?? []) {
    const q = new URLSearchParams({ path: a.path });
    const key = new URLSearchParams();
    for (const p of a.params) if (p.required) key.set(p.name, given[p.name] ?? "");
    if (a.path.startsWith("/api/folder") && key.has("path")) key.set("path", k.folder);
    if (a.window) key.set("window", "1y");
    const whole = new URLSearchParams({ key: `${a.path}?${key}` });
    await measure(
      "api",
      `answer ${a.path}`,
      get(`/api/reports/${k.id}/answer?${whole}`),
      RUNS,
      about,
    );
    if (a.path === "/api/people") {
      q.set("window", "all");
      q.set("format", "csv");
      await measure(
        "api",
        "answer /api/people as CSV",
        get(`/api/reports/${k.id}/answer?${q}`),
        RUNS,
        about,
      );
    }
  }
  const files = ["tree", "coupling", "branches", "branch-1", "pulls", `pull-${k.pull}`];
  for (const f of files)
    await measure(
      "api",
      `git/${f.replace(/\d+/, "N")}.json`,
      get(`/api/reports/${k.id}/git/${f}.json`),
      RUNS,
      about,
    );
  for (const part of ["map", "names"])
    await measure(
      "api",
      `atlas ${part}`,
      get(`/api/reports/${k.id}/atlas?part=${part}`),
      RUNS,
      about,
    );
  await measure("api", "commits", get(`/api/reports/${k.id}/commits`), RUNS, about);
  await measure("api", "commits, words", get(`/api/reports/${k.id}/commits?q=fix`), RUNS, about);
  await measure(
    "api",
    "commits, one person",
    get(`/api/reports/${k.id}/commits?person=${k.person}`),
    RUNS,
    about,
  );
  await measure("api", "blob", get(`/api/reports/${k.id}/blob/${k.blob}`), RUNS, about);
  for (const card of [
    "repository",
    "people",
    "land",
    "age",
    "release",
    "numbers",
    "strip",
    "badge-status",
    "badge-bus-factor",
    "badge-maintainers",
    "badge-last-release",
  ])
    for (const format of ["svg", "png"])
      await measure(
        "card",
        `repository/${card}.${format}`,
        get(`/api/cards/gh/${k.id}/${card}.${format}`),
        5,
        about,
      );
}

async function others(token: string): Promise<void> {
  await measure("api", "health", get("/api/health"));
  await measure("api", "catalog", get("/api/reports/catalog"));
  await measure("api", "install", get("/api/install"));
  await measure("api", "auth/get-session", get("/api/auth/get-session"));
  await measure("api", "telemetry", () =>
    ask("/api/telemetry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  );
  for (const file of ["proof.md", "proof.pdf"])
    await measure(
      "api",
      `work/${file}`,
      get(`/api/work/u/alice/${file}?from=${WORK.from}&to=${WORK.to}`),
    );
  for (const card of [
    "years",
    "year",
    "days",
    "numbers",
    "where",
    "languages",
    "still",
    "works",
    "milestone-first",
    "strip",
    "preview",
  ])
    for (const format of ["svg", "png"])
      await measure(
        "card",
        `person/${card}.${format}`,
        get(`/api/cards/u/alice/${card}.${format}`),
        5,
      );
  await measure("card", "place/place.png", get("/api/cards/u/alice/acme/ownership/place.png"), 5);
  await measure("card", "versus/versus.png", get("/api/cards/vs/alice/bob/versus.png"), 5);
  await measure("card", "organisation/projects.png", get("/api/cards/org/acme/projects.png"), 5);
  await measure("card", "site/preview.png", get("/api/cards/site/preview.png"), 5);
  add("mcp", "token", { made: token.length > 0 });
}

async function mcp(k: Known, token: string): Promise<void> {
  const tool = (method: string, params: unknown) =>
    ask("/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        cookie: "",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "accept-encoding": "identity",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const listed = await measure("mcp", "tools/list", () => tool("tools/list", {}));
  const tools = ((json(listed).result as Json | undefined)?.tools ?? []) as {
    name: string;
    inputSchema: {
      properties?: Record<string, { enum?: string[] }>;
      required?: string[];
    };
  }[];
  const given: Json = {
    owner: k.owner,
    repo: k.repo,
    path: k.file,
    id: k.person,
    ids: k.people.join(","),
    sha: k.sha,
    tag: k.tag,
    number: k.pull,
    login: "alice",
    a: "alice",
    b: "bob",
    repos: [k.id, repos.find((r) => r !== k.id) ?? "acme/ownership"],
    from: WORK.from,
    to: WORK.to,
    owners: "* @alice\n",
    q: "fix",
  };
  for (const t of tools) {
    const args: Json = {};
    for (const name of t.inputSchema.required ?? [])
      args[name] = given[name] ?? t.inputSchema.properties?.[name]?.enum?.[0] ?? "1";
    if (t.name === "read_answer") args.path = "/api/risk";
    if (t.name === "read_issue") args.number = k.issue;
    if (t.name === "read_org") args.owner = "acme";
    const got = await measure(
      "mcp",
      t.name,
      () => tool("tools/call", { name: t.name, arguments: args }),
      6,
      { repo: k.id },
    );
    const result = json(got).result as
      | { isError?: boolean; content?: { text: string }[] }
      | undefined;
    if (result?.isError)
      add("mcp-error", t.name, { repo: k.id, error: result.content?.[0]?.text.slice(0, 200) });
  }
}

async function functions(k: Known, writes: boolean): Promise<Set<string>> {
  const repo = { owner: k.owner, repo: k.repo };
  const pair = { a: "alice", b: "bob" };
  const alice = { login: "alice" };
  const path = { ...repo, path: k.file };
  const pull = { ...repo, number: k.pull };
  const asks: [string, unknown?][] = [
    ["getLookup", repo],
    ["getBuildProgress", repo],
    ["getReportHead", repo],
    ["getReportEntry", { ...repo, key: "/api/overview?window=1y" }],
    ["getCommitPage", { ...repo, search: "" }],
    ["getCodeStory", path],
    ["getCodeLog", { ...path, page: 1 }],
    ["getCodeBlame", path],
    ["getGitStatus", repo],
    ["getBranches", repo],
    ["getPathHistory", path],
    ["getBranchInsight", { ...repo, position: 1 }],
    ["getBranchLive", { ...repo, branch: k.branch }],
    ["getCommit", { ...repo, sha: k.sha }],
    ["getCommitPatch", { ...repo, sha: k.sha }],
    ["getIssues", { ...repo, state: "all", window: "all" }],
    ["getIssueStats", { ...repo, window: "all" }],
    ["getIssue", { ...repo, number: k.issue }],
    ["getPulls", { ...repo, state: "merged" }],
    ["getPullStats", { ...repo, window: "all" }],
    ["getPullAuthors", repo],
    ["getPullLabels", repo],
    ["getPullInsight", pull],
    ["getPull", pull],
    ["getPullConversation", pull],
    ["getPullChanges", pull],
    ["getPullBoard", repo],
    ["getPullWaits", { ...repo, window: "all" }],
    ["getReviewPairs", { ...repo, window: "all" }],
    ["getReviewTrend", repo],
    ["getPullLive", pull],
    ["getFileReviewers", path],
    ["getDigestHook", repo],
    ["searchContents", { q: "fix", repo: k.id }],
    ["searchContents", { q: "fix" }],
    ["getComparison", { repos: [k.id, repos.find((r) => r !== k.id) ?? "acme/ownership"] }],
  ];
  const people: [string, unknown?][] = [
    ["getMe"],
    ["getViewer"],
    ["getMyTokens"],
    ["getMySettings"],
    ["getCardPage", alice],
    ["getMyCopies"],
    ["getDashboard"],
    ["getAllowance"],
    ["getNeeds"],
    ["getLately"],
    ["getMyRepositories"],
    ["getMonday"],
    ["getMergedLast", alice],
    ["getMyOrgs"],
    ["getProjects", { owner: "acme" }],
    ["getProjectUse", { owner: "acme" }],
    ["getProfileLookup", alice],
    ["getProfile", alice],
    ["getFullProfile", alice],
    ["getEngine", alice],
    ["getTraits", alice],
    ["getYouWindow", { ...alice, span: "1y" }],
    ["getPersonDays", alice],
    ["getTogether", pair],
    ["search", { q: "ali" }],
    ["searchNames", { q: "own" }],
    ["getMyChoices"],
    ["getVersus", pair],
    ["getVersusFull", pair],
    ["getWork", WORK],
    ["getWorkMore", WORK],
  ];
  const seen = new Set<string>();
  for (const [name, data] of [...asks, ...(writes ? people : [])]) {
    seen.add(name);
    const scoped = asks.some(([n]) => n === name);
    await measure(
      "function",
      `${name}${name === "searchContents" ? ((data as Json).repo ? " (one repository)" : " (all)") : ""}`,
      () => call(name, "GET", data),
      RUNS,
      { repo: scoped ? k.id : null },
    );
  }
  if (!writes) return seen;
  const post: [string, unknown?][] = [
    ["getReported", { repos: [k.id, "acme/ownership", "nobody/nothing"] }],
    ["saveMySettings", { window: "1y" }],
    ["saveMyChoices", { listed: true }],
    ["setPinned", { ...repo, pinned: true }],
    ["setPinned", { ...repo, pinned: false }],
    ["setNeedDone", { key: "perf:one", done: true }],
    ["chooseMyRepositories", { repositories: [{ id: "acme/private-thing", followed: true }] }],
    ["makeMondayFeed"],
    ["makeFeedAddress", repo],
    ["setDigestHook", { ...repo, url: "https://hooks.slack.com/services/T000/B000/perf" }],
    ["dropDigestHook", repo],
    ["readAllOrg", { owner: "nobody" }],
    ["startBuild", repo],
  ];
  for (const [name, data] of post) {
    seen.add(name);
    await measure("function", `${name} (write)`, () => call(name, "POST", data), 5);
  }
  const feed = (await call("makeFeedAddress", "POST", repo)).body.toString("utf8");
  const address = /\/api\/feeds\/[^"\\]+/.exec(feed)?.[0]?.replace(/\\u0026/g, "&");
  if (address) await measure("api", "feed of a repository", get(address), RUNS, { repo: k.id });
  for (const kind of [
    { kind: "report", ...repo },
    { kind: "profile", ...alice },
    { kind: "versus", ...pair },
    { kind: "work", ...WORK },
    { kind: "org", owner: "acme" },
  ]) {
    const made = await measure(
      "function",
      `shareCopy, ${kind.kind} (write)`,
      () => call("shareCopy", "POST", kind),
      3,
    );
    const link = /\/copy\/([A-Za-z0-9_-]+)|"s":"([A-Za-z0-9_-]{10,40})"/.exec(
      made?.body.toString("utf8") ?? "",
    );
    const id = link?.[1] ?? link?.[2];
    if (!id) continue;
    await measure("function", `getCopy, ${kind.kind}`, () => call("getCopy", "GET", { id }));
    if (kind.kind === "work")
      await measure("function", "getSharedWork", () => call("getSharedWork", "GET", { id }));
    if (kind.kind === "org")
      await measure(
        "function",
        "deleteMyCopy (write)",
        () => call("deleteMyCopy", "POST", { id }),
        1,
      );
  }
  for (const name of ["shareCopy", "getCopy", "getSharedWork", "deleteMyCopy", "makeMyToken"])
    seen.add(name);
  const bob = await cookieOf("bob");
  await measure(
    "function",
    "revokeMyToken (write)",
    () => call("revokeMyToken", "POST", { id: "none" }, bob),
    3,
  );
  await measure("function", "deleteMe (write)", () => call("deleteMe", "POST", undefined, bob), 1);
  seen.add("revokeMyToken").add("deleteMe");
  add("coverage", "server functions", {
    built: FUNCTIONS.size,
    asked: seen.size,
    missing: [...FUNCTIONS.keys()].filter((n) => !seen.has(n)),
  });
  return seen;
}

async function loads(k: Known): Promise<void> {
  const overview = new URLSearchParams({ key: "/api/overview?window=1y" });
  const targets: [string, string][] = [
    ["health", "/api/health"],
    ["one answer", `/api/reports/${k.id}/answer?${overview}`],
    ["commits", `/api/reports/${k.id}/commits`],
    ["overview page", `/gh/${k.id}`],
    ["risk page", `/gh/${k.id}?screen=risk`],
    ["home page", "/dashboard"],
    ["privacy page", "/privacy"],
  ];
  const script = join(out, "load.lua");
  writeFileSync(
    script,
    `done = function(s, l, r) io.write(string.format("\\nWRK %d %d %.3f %.3f %.3f %.3f %d\\n", s.requests, s.duration, l:percentile(50)/1000, l:percentile(95)/1000, l:percentile(99)/1000, l.max/1000, s.errors.status + s.errors.timeout + s.errors.read)) end`,
  );
  for (const [name, path] of targets)
    for (const clients of [1, 8, 32]) {
      await rows("DELETE FROM rate_limits");
      const said = await phase(
        `load: ${name}, ${clients}`,
        () =>
          new Promise<string>((done) => {
            let text = "";
            const child = spawn("wrk", [
              "-t1",
              `-c${clients}`,
              "-d8s",
              "--timeout",
              "60s",
              "-H",
              `cookie: ${cookie}`,
              "-H",
              "accept-encoding: gzip",
              "-s",
              script,
              `${site}${path}`,
            ]);
            child.stdout.on("data", (d: Buffer) => (text += d.toString()));
            child.on("close", () => done(text));
          }),
      );
      const m = /WRK (\d+) (\d+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) (\d+)/.exec(said);
      if (!m) {
        add("site-load", `${name}, ${clients} at once`, { failed: said.slice(-200) });
        continue;
      }
      add("site-load", `${name}, ${clients} at once`, {
        repo: k.id,
        per_second: round(Number(m[1]) / (Number(m[2]) / 1e6), 1),
        p50_ms: Number(m[3]),
        p95_ms: Number(m[4]),
        p99_ms: Number(m[5]),
        max_ms: Number(m[6]),
        requests: Number(m[1]),
        errors: Number(m[7]),
      });
    }
}

const LOADING = '[class*="-skeleton"], [aria-busy="true"]';

async function quiet(page: Page): Promise<boolean> {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  return page
    .waitForFunction((s) => document.querySelectorAll(s).length === 0, LOADING, { timeout: 20_000 })
    .then(
      () => true,
      () => false,
    );
}

type View = { area?: string; phone?: boolean; watched?: boolean };

async function browse(
  k: Known | null,
  base = site,
  list?: [string, string][],
  how: View = {},
): Promise<void> {
  const executablePath = process.env.CHROMIUM || undefined;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}) });
  const targets: [string, string][] =
    list ?? (k ? screensOf(k).map(([name, q]) => [name, `/gh/${k.id}${q ? `?${q}` : ""}`]) : PAGES);
  const functionsSeen = new Map<string, number[]>();
  for (const [name, path] of targets) {
    const runs: Json[] = [];
    for (let i = 0; i < 3; i++) {
      const context = await browser.newContext(
        how.phone
          ? devices["Pixel 7"]
          : {
              viewport: { width: 1440, height: 900 },
              ...(how.watched ? { userAgent: devices["Desktop Chrome"]?.userAgent } : {}),
            },
      );
      const split = cookie.indexOf("=");
      await context.addCookies([
        { name: cookie.slice(0, split), value: cookie.slice(split + 1), url: site },
        ...(how.watched ? [{ name: "commitscape.analytics", value: "all", url: site }] : []),
      ]);
      const page = await context.newPage();
      if (how.watched)
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "webdriver", { get: () => false });
          Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
        });
      await page.addInitScript(() => {
        const w = window as unknown as {
          perf: { lcp: number; cls: number; long: number; n: number };
        };
        w.perf = { lcp: 0, cls: 0, long: 0, n: 0 };
        const watch = (type: string, fn: (e: PerformanceEntry) => void) =>
          new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({
            type,
            buffered: true,
          });
        watch("largest-contentful-paint", (e) => (w.perf.lcp = e.startTime));
        watch("layout-shift", (e) => {
          const s = e as unknown as { value: number; hadRecentInput: boolean };
          if (!s.hadRecentInput) w.perf.cls += s.value;
        });
        watch("longtask", (e) => {
          w.perf.long += Math.max(0, e.duration - 50);
          w.perf.n += 1;
        });
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Performance.enable");
      if (how.phone) {
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: 1_600_000 / 8,
          uploadThroughput: 750_000 / 8,
        });
      }
      const kinds = new Map<string, string>();
      let [bytes, script, requests] = [0, 0, 0];
      cdp.on("Network.responseReceived", (e) => kinds.set(e.requestId, e.type));
      cdp.on("Network.loadingFinished", (e) => {
        requests += 1;
        bytes += e.encodedDataLength;
        if (kinds.get(e.requestId) === "Script") script += e.encodedDataLength;
      });
      page.on("requestfinished", (r) => {
        const id = /\/_serverFn\/([0-9a-f]{40,})/.exec(r.url())?.[1];
        if (!id) return;
        const known = nameOf.get(id) ?? id.slice(0, 8);
        functionsSeen.set(known, [...(functionsSeen.get(known) ?? []), r.timing().responseEnd]);
      });
      const started = performance.now();
      const ok = await page
        .goto(`${base}${path}`, { waitUntil: "load", timeout: 60_000 })
        .then(() => quiet(page))
        .catch(() => false);
      const ready = performance.now() - started;
      const seen = await page
        .evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return {
            ...(window as unknown as { perf: Json }).perf,
            ttfb: nav.responseStart,
            dom: nav.domContentLoadedEventEnd,
            load: nav.loadEventEnd,
            fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
            nodes: document.querySelectorAll("*").length,
          };
        })
        .catch(() => ({}) as Json);
      const { metrics } = await cdp.send("Performance.getMetrics");
      const metric = (n: string) => metrics.find((m) => m.name === n)?.value ?? 0;
      runs.push({
        ...seen,
        ready,
        ok,
        bytes,
        script,
        requests,
        heap: metric("JSHeapUsedSize") / 1e6,
        script_ms: metric("ScriptDuration") * 1000,
        layout_ms: (metric("LayoutDuration") + metric("RecalcStyleDuration")) * 1000,
        task_ms: metric("TaskDuration") * 1000,
      });
      await context.close();
    }
    const of = (key: string, d = 0) =>
      round(
        at(
          runs.map((r) => Number(r[key] ?? 0)),
          0.5,
        ),
        d,
      );
    add(how.area ?? "browser", name, {
      repo: k?.id ?? null,
      ttfb_ms: of("ttfb"),
      fcp_ms: of("fcp"),
      lcp_ms: of("lcp"),
      load_ms: of("load"),
      ready_ms: of("ready"),
      blocking_ms: of("long"),
      long_tasks: of("n"),
      cls: of("cls", 3),
      script_ms: of("script_ms"),
      layout_ms: of("layout_ms"),
      task_ms: of("task_ms"),
      heap_mb: of("heap", 1),
      nodes: of("nodes"),
      requests: of("requests"),
      kb: round(of("bytes") / 1000),
      script_kb: round(of("script") / 1000),
      settled: runs.every((r) => r.ok),
    });
  }
  if (k && !how.area) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const split = cookie.indexOf("=");
    await context.addCookies([
      { name: cookie.slice(0, split), value: cookie.slice(split + 1), url: site },
    ]);
    const page = await context.newPage();
    for (const screen of [
      "people",
      "activity",
      "commits",
      "risk",
      "releases",
      "code",
      "pulls",
      "issues",
      "deps",
      "vitals",
    ]) {
      const times: number[] = [];
      for (let i = 0; i < 3; i++) {
        await page.goto(`${site}/gh/${k.id}`, { waitUntil: "load" });
        await quiet(page);
        const link = page.locator(`a[href*="screen=${screen}"]`).first();
        if ((await link.count()) === 0) break;
        const started = performance.now();
        const moved = await link.click({ timeout: 5_000 }).then(
          () =>
            page.waitForURL(new RegExp(`screen=${screen}`), { timeout: 15_000 }).then(
              () => true,
              () => false,
            ),
          () => false,
        );
        if (!moved) break;
        await page
          .waitForFunction((s) => document.querySelectorAll(s).length === 0, LOADING, {
            timeout: 20_000,
            polling: 16,
          })
          .catch(() => undefined);
        times.push(performance.now() - started);
      }
      add(
        "click",
        `overview to ${screen}`,
        times.length
          ? { repo: k.id, p50_ms: round(at(times, 0.5)), wall_ms: times.map((t) => round(t)) }
          : { repo: k.id, failed: "no link to it" },
      );
    }
    await context.close();
  }
  for (const [name, times] of how.area ? [] : functionsSeen)
    add("browser-fn", name, {
      repo: k?.id ?? null,
      n: times.length,
      p50_ms: round(at(times, 0.5)),
      p95_ms: round(at(times, 0.95)),
    });
  await browser.close();
}

async function database(): Promise<void> {
  for (const t of await rows(
    `SELECT schemaname || '.' || relname AS name, n_live_tup::int AS rows, round(pg_table_size(relid) / 1e6, 2)::float AS table_mb, round(pg_indexes_size(relid) / 1e6, 2)::float AS index_mb, seq_scan::int AS seq_scans, seq_tup_read::bigint::float AS seq_rows, idx_scan::int AS index_scans FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 40`,
  ))
    add("table", String(t.name), t);
  for (const i of await rows(
    `SELECT indexrelname AS name, relname AS "table", round(pg_relation_size(indexrelid) / 1e6, 2)::float AS mb FROM pg_stat_user_indexes WHERE idx_scan = 0 AND schemaname = 'public' AND pg_relation_size(indexrelid) > 500000 ORDER BY pg_relation_size(indexrelid) DESC LIMIT 25`,
  ))
    add("index-unused", String(i.name), i);
  add("database", "whole", {
    ...(await one(
      `SELECT round(pg_database_size(current_database()) / 1e6, 1)::float AS mb, blks_hit::float AS hit, blks_read::float AS read, temp_files::int, round(temp_bytes / 1e6, 1)::float AS temp_mb FROM pg_stat_database WHERE datname = current_database()`,
    )),
  });
}

async function queues(): Promise<void> {
  for (const j of await rows(
    `SELECT name, state::text, data->>'repoId' AS repo, extract(epoch FROM started_on - greatest(created_on, start_after))::float AS wait_s, extract(epoch FROM completed_on - started_on)::float AS run_s FROM pgboss.job WHERE name = ANY($1) ORDER BY created_on`,
    [QUEUES],
  ))
    add("job", String(j.name), {
      ...j,
      wait_s: round(Number(j.wait_s), 2),
      run_s: round(Number(j.run_s), 2),
    });
}

function bundles(): void {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
    );
  const { gzipSync, brotliCompressSync } = createRequire(import.meta.url)(
    "node:zlib",
  ) as typeof import("node:zlib");
  for (const [name, dir] of [
    ["site, browser", "apps/site/.output/public"],
    ["site, server", "apps/site/.output/server"],
    ["builder", "apps/builder/dist"],
    ["landing", "apps/landing/dist"],
    ["docs", "apps/docs/dist"],
  ] as const) {
    let files: string[];
    try {
      files = walk(join(root, dir));
    } catch {
      continue;
    }
    const kinds: Record<string, { files: number; kb: number; gzip_kb: number; brotli_kb: number }> =
      {};
    const largest: { file: string; kb: number; gzip_kb: number }[] = [];
    for (const f of files) {
      const size = statSync(f).size;
      const kind = /\.(js|mjs|css|html|woff2|map|wasm|node|json)$/.exec(f)?.[1] ?? "other";
      const packs = ["js", "mjs", "css", "html"].includes(kind) && dir.endsWith("server") === false;
      const body = packs ? readFileSync(f) : null;
      const gzip = body ? gzipSync(body).length : 0;
      const k = (kinds[kind] ??= { files: 0, kb: 0, gzip_kb: 0, brotli_kb: 0 });
      k.files += 1;
      k.kb += size / 1000;
      k.gzip_kb += gzip / 1000;
      k.brotli_kb += body ? brotliCompressSync(body).length / 1000 : 0;
      if (kind !== "map")
        largest.push({
          file: f.slice(root.length + 1),
          kb: round(size / 1000),
          gzip_kb: round(gzip / 1000),
        });
    }
    for (const k of Object.values(kinds))
      Object.assign(k, {
        kb: round(k.kb),
        gzip_kb: round(k.gzip_kb),
        brotli_kb: round(k.brotli_kb),
      });
    add("bundle", name, {
      files: files.length,
      kinds,
      largest: largest.sort((a, b) => b.kb - a.kb).slice(0, 12),
    });
  }
}

const GITHUB_REST = 70_000;

async function github(token: string): Promise<void> {
  await rows("UPDATE account SET access_token = $1 WHERE user_id = 'u-alice'", [
    await symmetricEncrypt({ key: "e2e-secret-e2e-secret-e2e-secret-e2e", data: token }),
  ]);
  const html = { headers: { accept: "text/html" } };
  const asked = async (op: string, how: () => Promise<Got>, about: Json = {}) => {
    await measure("github", op, how, 4, about);
  };
  const isReading = (said: unknown): boolean => {
    if (typeof said !== "object" || said === null) return false;
    const { state, reading, waiting, ...rest } = said as Json;
    return (
      state === "reading" ||
      reading === true ||
      waiting === true ||
      Object.values(rest).some((v) => !Array.isArray(v) && isReading(v))
    );
  };
  const readable = (got: Got): unknown => {
    const text = got.body.toString("utf8");
    try {
      return seroval.fromCrossJSON(JSON.parse(text), { refs: new Map() });
    } catch {
      throw new Error(text.replace(/[^\x20-\x7e]/g, "").slice(0, 200));
    }
  };
  const page = async (name: string, path: string, of: string, data: Json) => {
    await new Promise((go) => setTimeout(go, GITHUB_REST));
    let since: number | null = performance.now();
    await asked(name, () => ask(path, html));
    await asked(`all of it, from when it was first asked for: ${name}`, async () => {
      const from = since ?? performance.now();
      since = null;
      for (;;) {
        const got = await call(of, "GET", data);
        const ms = performance.now() - from;
        if (ms > 180_000 || !isReading(readable(got))) return { ...got, ms };
        await new Promise((go) => setTimeout(go, 100));
      }
    });
  };
  const month = "from=2026-12-01&to=2026-12-24";
  for (const login of ["gaearon", "sophiebits", "sindresorhus"]) {
    await page(`profile page, ${login}`, `/u/${login}`, "getFullProfile", { login });
    await asked(`getProfile, ${login}`, () => call("getProfile", "GET", { login }));
    await asked(`getFullProfile, ${login}`, () => call("getFullProfile", "GET", { login }));
    await asked(`getPersonDays, ${login}`, () => call("getPersonDays", "GET", { login }));
    await asked(`getTraits, ${login}`, () => call("getTraits", "GET", { login }));
    await asked(`getMergedLast, ${login}`, () => call("getMergedLast", "GET", { login }));
    await asked(`getYouWindow, ${login}`, () => call("getYouWindow", "GET", { login, span: "1y" }));
    await asked(`proof of work page, ${login}`, () => ask(`/u/${login}/work?${month}`, html));
    await asked(`work/proof.pdf, ${login}`, () => ask(`/api/work/u/${login}/proof.pdf?${month}`));
    await asked(`work, a file that is not there, ${login}`, () =>
      ask(`/api/work/u/${login}/nothing.md?from=2026-11-01&to=2026-11-30`),
    );
    await asked(`cards page, ${login}`, () => ask(`/u/${login}/cards`, html));
  }
  await asked("versus page, two read before", () => ask("/vs/gaearon/sophiebits", html));
  await page("versus page, two never read", "/vs/tj/yyx990803", "getVersus", {
    a: "tj",
    b: "yyx990803",
  });
  await asked("getVersusFull", () =>
    call("getVersusFull", "GET", { a: "gaearon", b: "sophiebits" }),
  );
  await asked("getTogether", () => call("getTogether", "GET", { a: "gaearon", b: "sophiebits" }));
  for (const owner of ["sharkdp", "facebook"]) {
    await page(`organisation page, ${owner}`, `/org/${owner}`, "getProjects", { owner });
    await asked(`getProjects, ${owner}`, () => call("getProjects", "GET", { owner }));
  }
  await asked("search", () => call("search", "GET", { q: "react" }));
  await asked("getLookup, a new repository", () =>
    call("getLookup", "GET", { owner: "sharkdp", repo: "bat" }),
  );
  await asked("getAllowance", () => call("getAllowance", "GET"));
}

async function aged(id: string): Promise<void> {
  await rows(
    "UPDATE repositories SET report_at = report_at - 200000, checked_at = checked_at - 200000 WHERE id = $1",
    [id],
  );
  await rows("UPDATE builds SET requested_at = requested_at - 200000 WHERE repo_id = $1", [id]);
}

const PRIVATE = "acme/private-thing";

async function phones(): Promise<void> {
  const id = repos[0] ?? "";
  await buildOnce(id, "cold Build", 60);
  REMOTES[PRIVATE] = process.env.E2E_PRIVATE_REMOTE ?? "";
  await buildOnce(PRIVATE, "cold Build", 60);
  await buildOnce("acme/ownership", "smallest fixture", 10);
  const both = [await knownOf(id), await knownOf(PRIVATE)];
  for (const k of both) {
    await pages(k);
    await reports(k);
    await functions(k, false);
  }
  const [k] = both;
  if (k) await browse(k, site, undefined, { area: "phone", phone: true });
  await browse(null, site, undefined, { area: "phone", phone: true });
}

function sink(on: number): { requests: number; bytes: number } {
  const seen = { requests: 0, bytes: 0 };
  const scripts = dirname(createRequire(import.meta.url).resolve("posthog-js"));
  createServer((req, res) => {
    seen.requests += 1;
    req.on("data", (d: Buffer) => (seen.bytes += d.length));
    req.on("end", () => {
      const { pathname } = new URL(req.url ?? "/", site);
      const script = join(scripts, basename(pathname));
      const js = pathname.endsWith(".js") && existsSync(script);
      res.writeHead(200, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "content-type": js ? "text/javascript" : "application/json",
      });
      if (js) return res.end(readFileSync(script));
      res.end(
        JSON.stringify(
          pathname.endsWith("/config")
            ? {
                token: "phc_test",
                hasFeatureFlags: false,
                supportedCompression: ["gzip-js"],
                heatmaps: true,
                capturePerformance: { network_timing: true, web_vitals: true },
                elementsChainAsString: true,
                surveys: false,
                sessionRecording: { endpoint: "/s/", consoleLogRecordingEnabled: true },
              }
            : { status: 1 },
        ),
      );
    });
  })
    .listen(on, "127.0.0.1")
    .unref();
  return seen;
}

async function watched(): Promise<void> {
  const id = repos[0] ?? "";
  const on = Boolean(process.env.SENTRY_DSN);
  const seen = sink(port + 10);
  await buildOnce(id, "cold Build", 20);
  await buildOnce("acme/ownership", "smallest fixture", 10);
  const k = await knownOf(id);
  await phase("pages", async () => {
    await pages(k);
    await pages(null);
  });
  await loads(k);
  await phase("browser", () =>
    browse(
      null,
      site,
      [
        ["overview", `/gh/${id}`],
        ["risk", `/gh/${id}?screen=risk`],
        ["home", "/dashboard"],
      ],
      { area: "watched", watched: on },
    ),
  );
  await sleep(10_000);
  add("sink", on ? "monitoring on" : "monitoring off", { ...seen });
  const minutes = Number(process.env.PERF_SOAK_MINUTES ?? 0);
  if (minutes) await soak(k, minutes);
}

async function soak(k: Known, minutes: number): Promise<void> {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", REMOTES[k.id] ?? "", ...args], { encoding: "utf8" }).trim();
  const ref = git("symbolic-ref", "HEAD");
  const tips = git("rev-list", "--first-parent", `--max-count=${BEHIND}`, "HEAD").split("\n");
  const until = Date.now() + minutes * 60_000;
  const paths = [
    ...screensOf(k).map(([, q]) => `/gh/${k.id}${q ? `?${q}` : ""}`),
    ...PAGES.slice(0, -1).map(([, path]) => path),
  ];
  let [asked, failed, built] = [0, 0, 0];
  let times: number[] = [];
  const visit = async (from: number) => {
    for (let i = from; Date.now() < until; i += 4) {
      const day = (n: number) => 1_515_024_000 + n * 86_400;
      const key = `/api/overview?from=${day(i % 1500)}&to=${day(1600 + Math.floor(i / 1500)) - 1}`;
      const got = await ask(
        i % 5 === 0
          ? `/api/reports/${k.id}/answer?${new URLSearchParams({ key })}`
          : (paths[i % paths.length] ?? "/"),
        { headers: { accept: "text/html" } },
      ).catch(() => null);
      asked += 1;
      if (!got || got.status >= 400) failed += 1;
      else times.push(got.ms);
    }
  };
  const building = async () => {
    for (let i = 1; Date.now() < until; i++) {
      git("update-ref", ref, tips[tips.length - 1 - (i % tips.length)] ?? "HEAD");
      await aged(k.id);
      const since = Math.floor(Date.now() / 1000);
      await call("startBuild", "POST", { owner: k.owner, repo: k.repo });
      const last = await settled(k.id, since, 5);
      if (last.state === "done") built += 1;
      await sleep(5000);
    }
  };
  const counting = async () => {
    for (let minute = 1; minute <= minutes; minute++) {
      for (let i = 0; i < 60; i++) {
        await rows("DELETE FROM rate_limits");
        await sleep(1000);
      }
      const { mb } = await one(
        "SELECT round(pg_database_size(current_database()) / 1e6, 1)::float AS mb",
      );
      add("soak", `minute ${minute}`, {
        asked,
        failed,
        built,
        p50_ms: round(at(times, 0.5)),
        p95_ms: round(at(times, 0.95)),
        database_mb: mb,
      });
      times = [];
    }
  };
  await phase("soak", () =>
    Promise.all([visit(0), visit(1), visit(2), visit(3), building(), counting()]),
  );
  await phase("rest after the soak", () => sleep(120_000));
}

const part = process.env.PERF_PART;
if (part) {
  await (part === "phone" ? phones() : watched());
  await db.end();
  process.exit(0);
}
if (process.env.E2E_SITE_GITHUB_TOKEN) {
  await github(process.env.E2E_SITE_GITHUB_TOKEN);
  await db.end();
  process.exit(0);
}
bundles();
await phase("start of the Site", boots);
for (const id of repos) {
  const dir = REMOTES[id] ?? "";
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  const ref = git("symbolic-ref", "HEAD");
  const tip = git("rev-parse", "HEAD");
  const [owner = "", repo = ""] = id.split("/");
  steps(id);
  const looked = await call("getLookup", "GET", { owner, repo });
  add("builder", "first lookup", { repo: id, ms: round(looked.ms), status: looked.status });
  git("update-ref", ref, git("rev-parse", `HEAD~${BEHIND}`));
  await buildOnce(id, "cold Build", 60);
  if (ONLY && !wanted("builds")) {
    git("update-ref", ref, tip);
    continue;
  }
  await aged(id);
  await buildOnce(id, "nothing new", 30);
  git("update-ref", ref, tip);
  await aged(id);
  await buildOnce(id, `${BEHIND} commits behind`, 45);
}
for (const id of ["acme/ownership"]) await buildOnce(id, "smallest fixture", 10);
await queues();
const made = (await call("makeMyToken", "POST", { name: "perf" })).body.toString("utf8");
const token = /csp_[A-Za-z0-9_-]{40}/.exec(made)?.[0] ?? "";
const known: Known[] = [];
for (const id of repos) known.push(await knownOf(id));
console.log(known);
if (wanted("pages"))
  await phase("pages", async () => {
    for (const k of known) await pages(k);
    await pages(null);
  });
if (wanted("api"))
  await phase("report API", async () => {
    for (const k of known) await reports(k);
    await others(token);
  });
if (wanted("mcp"))
  await phase("MCP", async () => {
    for (const k of known) await mcp(k, token);
  });
if (wanted("functions"))
  await phase("server functions", async () => {
    for (const [i, k] of known.entries()) await functions(k, i === known.length - 1);
  });
const largest = known.at(-1);
if (largest && wanted("load")) await loads(largest);
await phase("browser", async () => {
  if (!wanted("browser")) return;
  for (const k of known) await browse(k);
  await browse(null);
  for (const [name, port_, list] of [
    ["landing", 8890, [["landing: home", "/"]]],
    [
      "docs",
      8891,
      [
        ["docs: home", "/"],
        ["docs: a page", "/docs"],
      ],
    ],
  ] as [string, number, [string, string][]][]) {
    const dir =
      name === "landing" ? "apps/landing/dist" : (process.env.PERF_DOCS ?? "apps/docs/dist/client");
    const child = spawn(
      "python3",
      ["-m", "http.server", String(port_), "--bind", "127.0.0.1", "--directory", join(root, dir)],
      { stdio: "ignore" },
    );
    await sleep(1000);
    await browse(null, `http://127.0.0.1:${port_}`, list).catch((e: unknown) => console.log(e));
    child.kill();
  }
});
await database();
add(
  "engine",
  "in the stack, at the end",
  json(await ask("/healthz", { base: `http://127.0.0.1:${port + 2}` })),
);
spawnSync("sync");
await db.end();
agent.destroy();
process.exit(0);
