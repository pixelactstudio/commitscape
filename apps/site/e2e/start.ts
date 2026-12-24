import { spawn, type ChildProcess } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pg from "pg";
import { fakeGitHub, REMOTES } from "./github.ts";

const site = resolve(import.meta.dirname, "..");
const root = resolve(site, "../..");
const port = Number(process.env.SITE_PORT ?? 8790);
const githubPort = port + 1;
const enginePort = port + 2;
const work = join(root, "target", "site-e2e-work");
const remotes = join(root, "target", "site-e2e-git");
const admin =
  process.env.E2E_DATABASE_URL ?? "postgres://commitscape:commitscape@localhost:5434/commitscape";
const bin = [
  process.env.COMMITSCAPE_BIN,
  join(root, "target/release/commitscape"),
  join(root, "target/debug/commitscape"),
]
  .filter((p): p is string => !!p)
  .find((p) => existsSync(p));
if (!bin) throw new Error("build commitscape first: cargo build --release");
const engineBin = [
  process.env.COMMITSCAPE_ENGINE_BIN,
  join(root, "target/release/commitscape-engine"),
  join(root, "target/debug/commitscape-engine"),
]
  .filter((p): p is string => !!p)
  .find((p) => existsSync(p));
if (!engineBin)
  throw new Error("build the engine first: cargo build --release -p commitscape-engine");
const builderScript = join(root, "apps/builder/dist/builder.mjs");
if (!existsSync(builderScript))
  throw new Error("build the Builder first: pnpm --filter @commitscape/builder build");

const database = new pg.Client(admin);
await database.connect();
await database.query("DROP DATABASE IF EXISTS commitscape_e2e WITH (FORCE)");
await database.query("CREATE DATABASE commitscape_e2e");
await database.end();

for (const dir of [work, remotes]) rmSync(dir, { recursive: true, force: true });
mkdirSync(join(remotes, "acme"), { recursive: true });
symlinkSync(join(root, "fixtures", "ownership", ".git"), join(remotes, "acme", "ownership.git"));
symlinkSync(join(root, "fixtures", "ownership", ".git"), join(remotes, "acme", "slow.git"));
symlinkSync(
  process.env.E2E_PRIVATE_REMOTE || join(root, "fixtures", "coupling", ".git"),
  join(remotes, "acme", "private-thing.git"),
);
symlinkSync(join(root, "fixtures", "tags", ".git"), join(remotes, "acme", "tags.git"));
symlinkSync(join(root, "fixtures", "rhythm", ".git"), join(remotes, "acme", "rockets.git"));
symlinkSync(join(root, "fixtures", "merges", ".git"), join(remotes, "acme", "fuel.git"));
symlinkSync(join(root, "fixtures", "crafted", ".git"), join(remotes, "acme", "crafted.git"));
symlinkSync(join(root, "fixtures", "tags", ".git"), join(remotes, "acme", "engines.git"));
symlinkSync(join(root, "fixtures", "rhythm", ".git"), join(remotes, "acme", "boosters.git"));
for (const [id, dir] of Object.entries(REMOTES)) {
  mkdirSync(join(remotes, id.split("/")[0] ?? ""), { recursive: true });
  symlinkSync(dir, join(remotes, `${id}.git`));
}
const app = generateKeyPairSync("rsa", { modulusLength: 2048 });
const appPublic = app.publicKey.export({ type: "spki", format: "pem" }).toString();

const shared = {
  DATABASE_URL: admin.replace(/\/[^/?]+(\?|$)/, "/commitscape_e2e$1"),
  S3_ENDPOINT: process.env.E2E_S3_ENDPOINT ?? "http://localhost:9100",
  S3_BUCKET: "commitscape-reports",
  S3_ACCESS_KEY_ID: "commitscape",
  S3_SECRET_ACCESS_KEY: "commitscape",
  S3_FORCE_PATH_STYLE: "true",
  GITHUB_API: `http://127.0.0.1:${githubPort}`,
  ...(process.env.E2E_PRIVATE_REMOTE
    ? {
        GITHUB_APP_ID: "777",
        GITHUB_APP_PRIVATE_KEY: app.privateKey
          .export({ type: "pkcs8", format: "pem" })
          .toString(),
      }
    : {}),
};
const builderEnv = {
  ...shared,
  MIGRATIONS_DIR: join(root, "packages/server/drizzle"),
  COMMITSCAPE_BIN: join(site, "e2e", "slow-commitscape.sh"),
  COMMITSCAPE_REAL: bin,
  WORK_DIR: work,
  GIT_BASE: `file://${remotes}`,
  TIME_LIMIT_SECONDS: process.env.E2E_TIME_LIMIT_SECONDS ?? "4",
  MAX_REPOSITORY_MB: process.env.E2E_MAX_REPOSITORY_MB ?? "3000",
  SEED_LANGUAGES: "Shell",
  SEED_PER_LANGUAGE: "5",
  GITHUB_TOKEN: "ghs_builder",
  ...(process.env.E2E_BUILDER_GITHUB_TOKEN
    ? {
        GITHUB_API: "https://api.github.com",
        GITHUB_TOKEN: process.env.E2E_BUILDER_GITHUB_TOKEN,
      }
    : {}),
};
writeFileSync(
  join(root, "target", "site-e2e-env.json"),
  JSON.stringify({ builderScript, builderEnv, databaseUrl: shared.DATABASE_URL }),
);

const children: ChildProcess[] = [];
const github = await fakeGitHub(githubPort, appPublic);
const engineToken = "e2e-engine-token";
const engine = spawn(engineBin, [], {
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    PATH: process.env.PATH ?? "",
    ...shared,
    PORT: String(enginePort),
    ENGINE_TOKEN: engineToken,
    PACK_DIR: join(work, "packs"),
    COMMITSCAPE_THREADS: "2",
    RUST_LOG: "warn",
    ...(process.env.SENTRY_DSN ? { SENTRY_DSN: process.env.SENTRY_DSN } : {}),
  },
});
children.push(engine);
for (let i = 0; ; i++) {
  if (engine.exitCode !== null) throw new Error(`the engine exited with ${engine.exitCode}`);
  if (
    await fetch(`http://127.0.0.1:${enginePort}/healthz`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i > 200) throw new Error("the engine did not start");
  await new Promise((done) => setTimeout(done, 50));
}
const builder = spawn(process.execPath, [builderScript, "work"], {
  stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, ...builderEnv },
});
children.push(builder);
await new Promise<void>((ready, fail) => {
  builder.stdout?.on("data", (d: Buffer) => {
    process.stdout.write(d);
    if (d.toString().includes("builder working")) ready();
  });
  builder.on("exit", (code) => fail(new Error(`the Builder exited with ${code}`)));
});
children.push(
  spawn(
    process.execPath,
    [
      ...(process.env.SENTRY_DSN
        ? ["--import", join(site, ".output/server/instrument.server.mjs")]
        : []),
      join(site, ".output/server/index.mjs"),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        ...shared,
        ...(process.env.E2E_SITE_GITHUB_TOKEN ? { GITHUB_API: "https://api.github.com" } : {}),
        PORT: String(port),
        HOST: "127.0.0.1",
        BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
        BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e",
        MCP_TOKEN: "e2e-mcp-token-e2e-mcp-token-e2e-mcp-token",
        ENGINE_URL: `http://127.0.0.1:${enginePort}`,
        ENGINE_TOKEN: engineToken,
        GITHUB_TOKEN: process.env.E2E_SITE_GITHUB_TOKEN || "ghs_site",
        GITHUB_APP_CLIENT_ID: "Iv1.test",
        GITHUB_APP_CLIENT_SECRET: "test-client-secret",
      },
    },
  ),
);

const stop = () => {
  for (const c of children) c.kill();
  github.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
