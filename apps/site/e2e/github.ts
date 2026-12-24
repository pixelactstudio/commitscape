import { execFileSync } from "node:child_process";
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { estateAnswer } from "./estate.ts";
import { authorOf, commitSearch, graphqlAnswer } from "./graphql.ts";

/** Real clones served as GitHub repositories, from `E2E_REMOTES` ("owner/name=/path/to/bare.git,…"). */
export const REMOTES: Record<string, string> = Object.fromEntries(
  (process.env.E2E_REMOTES ?? "")
    .split(",")
    .filter((pair) => pair.includes("="))
    .map((pair) => [
      pair.slice(0, pair.indexOf("=")).toLowerCase(),
      pair.slice(pair.indexOf("=") + 1),
    ]),
);

const REMOTE_OWNERS = new Set(Object.keys(REMOTES).map((id) => id.split("/")[0] ?? ""));

function remoteRepo(id: string) {
  const dir = REMOTES[id] ?? "";
  const [owner = "", name = ""] = id.split("/");
  const sizeKb = Number(
    execFileSync("du", ["-sk", "-L", dir], { encoding: "utf8" }).split(/\s/)[0],
  );
  const branch = execFileSync("git", ["-C", dir, "symbolic-ref", "--short", "HEAD"], {
    encoding: "utf8",
  }).trim();
  return repo(owner, name, sizeKb, {
    default_branch: branch,
    pushed_at: new Date().toISOString(),
    stargazers_count: 1000,
  });
}

const recorded = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "github", `${name}.json`), "utf8"));

function repo(owner: string, name: string, size: number, extra: Record<string, unknown> = {}) {
  return {
    full_name: `${owner}/${name}`,
    private: false,
    visibility: "public",
    description: null,
    stargazers_count: 0,
    forks_count: 0,
    open_issues_count: 0,
    size,
    default_branch: "main",
    topics: [],
    archived: false,
    created_at: "2024-01-01T00:00:00Z",
    pushed_at: null,
    ...extra,
  };
}

const TOKENS: Record<string, string> = { ghu_alice: "alice", ghu_bob: "bob", ghu_dana: "dana" };

function who(req: IncomingMessage, appKey: KeyObject): string | null {
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  if (TOKENS[token]) return TOKENS[token] ?? null;
  const [head, claims, signature] = token.split(".");
  if (
    head &&
    claims &&
    signature &&
    verify("sha256", Buffer.from(`${head}.${claims}`), appKey, Buffer.from(signature, "base64url"))
  ) {
    const c = JSON.parse(Buffer.from(claims, "base64url").toString()) as {
      iss?: string;
      exp?: number;
    };
    if (c.iss === "777" && (c.exp ?? 0) > Date.now() / 1000) return "app";
  }
  return null;
}

export const fake = { next: "alice", aliceSees: true };

const ACME = ["ownership", "rockets", "fuel", "engines", "boosters"];

function acmeRepos(as: string) {
  const listed = (name: string, extra: Record<string, unknown> = {}) => ({
    name,
    full_name: `acme/${name}`,
    private: false,
    archived: false,
    pushed_at: "2024-06-01T00:00:00Z",
    ...extra,
  });
  return [
    ...ACME.map((name) => listed(name)),
    listed("attic", { archived: true, pushed_at: "2019-03-01T00:00:00Z" }),
    ...(as === "dana"
      ? [listed("vault", { private: true, pushed_at: "2024-05-01T00:00:00Z" })]
      : []),
  ];
}

export function fakeGitHub(port: number, appPublicKey: string): Promise<Server> {
  const appKey = createPublicKey(appPublicKey);
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith("/__as/")) {
      fake.next = url.pathname.slice("/__as/".length);
      return send(200, fake);
    }
    if (url.pathname === "/__alice_sees") {
      fake.aliceSees = url.searchParams.get("v") === "1";
      return send(200, fake);
    }
    if (url.pathname === "/login/oauth/authorize") {
      if (url.searchParams.get("client_id") !== "Iv1.test")
        return send(400, { error: "bad client" });
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", `code-${fake.next}`);
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/login/oauth/access_token") {
      let text = "";
      req.on("data", (d) => (text += d));
      req.on("end", () => {
        const b = JSON.parse(text) as {
          client_id?: string;
          client_secret?: string;
          code?: string;
          refresh_token?: string;
        };
        if (b.client_id !== "Iv1.test" || b.client_secret !== "test-client-secret")
          return send(200, { error: "incorrect_client_credentials" });
        const person = b.code?.replace("code-", "") ?? b.refresh_token?.replace("ghr_", "");
        if (person !== "alice" && person !== "bob")
          return send(200, { error: "bad_verification_code" });
        send(200, {
          access_token: `ghu_${person}`,
          expires_in: 28800,
          refresh_token: `ghr_${person}`,
          refresh_token_expires_in: 15897600,
          token_type: "bearer",
        });
      });
      return;
    }
    if (url.pathname === "/graphql" && req.method === "POST") {
      let text = "";
      req.on("data", (d) => (text += d));
      req.on("end", () => {
        const b = JSON.parse(text) as { query: string; variables?: Record<string, unknown> };
        send(
          200,
          b.query.includes("query Estate")
            ? estateAnswer(b.query, b.variables ?? {}, who(req, appKey))
            : graphqlAnswer(b.query, b.variables ?? {}),
        );
      });
      return;
    }
    if (url.pathname === "/search/commits")
      return send(200, commitSearch(url.searchParams.get("q") ?? ""));
    const as = who(req, appKey);
    if (url.pathname === "/user")
      return as && as !== "app"
        ? send(200, recorded(`user-${as}`))
        : send(401, { message: "Bad credentials" });
    if (url.pathname === "/user/installations")
      return send(
        200,
        as === "alice" ? recorded("installations-alice") : { total_count: 0, installations: [] },
      );
    if (url.pathname === "/user/installations/42/repositories")
      return as === "alice"
        ? send(200, recorded("installation-42-repositories"))
        : send(404, { message: "Not Found" });
    if (url.pathname === "/repos/acme/private-thing/installation")
      return as === "app"
        ? send(200, { id: 42 })
        : send(401, { message: "A JSON web token could not be decoded" });
    if (url.pathname === "/users/acme") return send(200, { login: "acme", type: "Organization" });
    const owned = /^\/(?:users|orgs)\/([^/]+)(\/repos)?$/.exec(url.pathname);
    if (owned && REMOTE_OWNERS.has((owned[1] ?? "").toLowerCase())) {
      const owner = (owned[1] ?? "").toLowerCase();
      if (!owned[2]) return send(200, { login: owner, type: "Organization" });
      const listed = Object.keys(REMOTES)
        .filter((id) => id.startsWith(`${owner}/`))
        .map((id) => ({
          name: id.split("/")[1],
          full_name: id,
          private: false,
          archived: false,
          pushed_at: new Date().toISOString(),
        }));
      return send(200, url.searchParams.get("page") === "1" ? listed : []);
    }
    if (url.pathname === "/users/dana") return send(200, { login: "dana", type: "User" });
    if (url.pathname === "/orgs/acme/repos")
      return as && as !== "app"
        ? send(200, url.searchParams.get("page") === "1" ? acmeRepos(as) : [])
        : send(401, { message: "Bad credentials" });
    if (url.pathname === "/user/repos")
      return as && as !== "app" ? send(200, []) : send(401, { message: "Bad credentials" });
    if (url.pathname === "/user/orgs")
      return as && as !== "app"
        ? send(
            200,
            as === "dana" ? [{ login: "acme", avatar_url: "http://127.0.0.1/acme.png" }] : [],
          )
        : send(401, { message: "Bad credentials" });
    if (url.pathname === "/repos/acme/vault/installation")
      return send(404, { message: "Not Found" });
    if (url.pathname === "/repos/bob/diary/installation")
      return send(404, { message: "Not Found" });
    if (url.pathname === "/repos/bob/diary")
      return as === "bob"
        ? send(200, repo("bob", "diary", 3, { private: true, visibility: "private" }))
        : send(404, { message: "Not Found" });
    if (url.pathname === "/app/installations/42/access_tokens") {
      return as === "app"
        ? send(201, {
            token: "ghs_install_42",
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
          })
        : send(401, {});
    }
    if (url.pathname === "/search/repositories") {
      const shell = url.searchParams.get("q")?.includes('language:"Shell"');
      return send(200, {
        total_count: shell ? 1 : 0,
        incomplete_results: false,
        items: shell
          ? [{ ...recorded("acme-ownership"), language: "Shell", stargazers_count: 42 }]
          : [],
      });
    }
    if (url.pathname === "/repos/acme/ownership/pulls/comments") {
      const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const note = (id: number, path: string, login: string, pull: number) => ({
        id,
        path,
        created_at: at,
        updated_at: at,
        pull_request_url: `http://127.0.0.1:${port}/repos/acme/ownership/pulls/${pull}`,
        user: { login, type: "User" },
      });
      return send(
        200,
        url.searchParams.get("page") === "1"
          ? [
              note(1, "alpha/f.txt", "alice", 4),
              note(2, "alpha/f.txt", "alice", 4),
              note(3, "alpha/f.txt", "carol", 2),
            ]
          : [],
      );
    }
    const one = /^\/repos\/acme\/ownership\/pulls\/(\d+)(\/files|\/comments|\/reviews)?$/.exec(
      url.pathname,
    );
    if (one) {
      const n = Number(one[1]);
      const first = url.searchParams.get("page") === "1";
      if (!one[2])
        return n <= 4 || n === 77
          ? send(200, {
              number: n,
              title: `Change ${n}`,
              state: "closed",
              merged: true,
              body: "Three is the number.",
              created_at: "2026-03-01T10:00:00Z",
              updated_at: "2026-03-02T10:00:00Z",
              closed_at: "2026-03-02T10:00:00Z",
              merged_at: "2026-03-02T10:00:00Z",
              user: { login: "bob" },
              merged_by: { login: "alice" },
              merge_commit_sha: "c".repeat(40),
              additions: 3,
              deletions: 1,
              changed_files: 2,
              commits: 1,
              comments: 0,
              draft: false,
              labels: [],
              head: {
                ref: "three",
                sha: "d".repeat(40),
                repo: { full_name: "acme/ownership", owner: { login: "acme" } },
              },
              base: { ref: "main" },
              html_url: `https://github.com/acme/ownership/pull/${n}`,
            })
          : send(404, { message: "Not Found" });
      if (one[2] === "/files")
        return send(
          200,
          first
            ? [
                {
                  filename: "alpha/f.txt",
                  status: "modified",
                  additions: 2,
                  deletions: 1,
                  patch: "@@ -1,2 +1,3 @@\n one\n-two\n+three\n+four",
                },
                {
                  filename: "pnpm-lock.yaml",
                  status: "modified",
                  additions: 1,
                  deletions: 1,
                  patch: "@@ -1,2 +1,2 @@\n a\n-b\n+c",
                },
              ]
            : [],
        );
      if (one[2] === "/comments")
        return send(
          200,
          first
            ? [
                {
                  id: 11,
                  path: "alpha/f.txt",
                  line: 2,
                  side: "RIGHT",
                  user: { login: "alice" },
                  created_at: "2026-03-02T09:00:00Z",
                  body: "Why three and not two?",
                  html_url: "https://github.com/acme/ownership/pull/4#discussion_r11",
                },
              ]
            : [],
        );
      return send(200, []);
    }
    const listed = /^\/repos\/([^/]+)\/([^/]+)\/pulls$/.exec(url.pathname);
    if (listed) {
      const id = `${listed[1]}/${listed[2]}`.toLowerCase();
      const open = id === "acme/ownership" && url.searchParams.get("state") === "open";
      return send(
        200,
        open
          ? [
              {
                number: 4,
                draft: false,
                state: "open",
                user: { login: "bob" },
                requested_reviewers: [{ login: "alice" }],
                requested_teams: [],
              },
            ]
          : [],
      );
    }
    const m = /^\/repos\/([^/]+)\/([^/?]+)(\/[a-z]+)?/.exec(url.pathname);
    if (!m) return send(404, { message: "Not Found" });
    const [, owner = "", name = "", part] = m;
    const id = `${owner}/${name}`.toLowerCase();
    let body: Record<string, unknown> | null;
    if (REMOTES[id]) body = remoteRepo(id);
    else if (id === "acme/ownership") body = recorded("acme-ownership");
    else if (id === "acme/private-thing")
      body = as === "alice" && fake.aliceSees ? recorded("acme-private-thing") : null;
    else if (id === "acme/secret")
      body =
        as === "alice" ? repo(owner, name, 10, { private: true, visibility: "private" }) : null;
    else if (id === "acme/vault")
      body = as === "dana" ? repo(owner, name, 10, { private: true, visibility: "private" }) : null;
    else if (id === "acme/huge") body = repo(owner, name, 5_000_000);
    else if (
      id === "acme/slow" ||
      id === "acme/tags" ||
      id === "acme/rockets" ||
      id === "acme/fuel" ||
      id === "acme/engines" ||
      id === "acme/boosters" ||
      id === "acme/crafted" ||
      /^acme\/r\d+$/.test(id)
    )
      body = repo(owner, name, 10);
    else body = null;
    if (!body) return send(404, { message: "Not Found" });
    if (part === "/languages")
      return send(200, id === "acme/ownership" ? { Text: 2400, Shell: 600 } : {});
    if (part === "/contributors")
      return send(
        200,
        id === "acme/ownership"
          ? [{ login: "alice", avatar_url: "http://127.0.0.1/a.png", contributions: 10 }]
          : [],
      );
    if (part === "/releases") return send(200, []);
    if (part === "/commits") {
      const sha = url.searchParams.get("sha") ?? "";
      const login = /^[0-9a-f]{40}$/.test(sha) ? authorOf(name, sha) : null;
      return send(200, login ? [{ sha, author: { login } }] : []);
    }
    return send(200, body);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
