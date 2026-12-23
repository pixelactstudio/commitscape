import { describe, expect, test } from "vite-plus/test";
import { createDb } from "./client";

describe("createDb", () => {
  test("keeps idle connections for minutes, with TCP keep-alive, and lets a finished process exit, and no query is compiled first", async () => {
    const { pool } = createDb("postgres://nobody@127.0.0.1:1/none", 3);
    expect(pool.options).toMatchObject({
      max: 3,
      idleTimeoutMillis: 300_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 30_000,
      allowExitOnIdle: true,
      options: "-c jit=off",
    });
    await pool.end();
  });
});
