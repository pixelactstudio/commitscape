import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { join, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;

const COUNTED_SINCE = new Set([
  "/api/ages",
  "/api/commit/facts",
  "/api/crowd",
  "/api/days",
  "/api/falls",
  "/api/file/facts",
  "/api/folder",
  "/api/folders",
  "/api/land",
  "/api/landscape",
  "/api/lives",
  "/api/outline",
  "/api/person/parts",
  "/api/signs",
  "/api/waiting",
  "/api/yours",
]);

async function asWrittenBefore(key: Uint8Array<ArrayBuffer>, locked: Uint8Array<ArrayBuffer>) {
  const iv = locked.slice(0, 12);
  const k = await webcrypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
  const plain = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv }, k, locked.slice(12));
  const report = JSON.parse(gunzipSync(Buffer.from(plain)).toString()) as {
    data: Record<string, unknown>;
  };
  const all = Object.keys(report.data);
  const kept = all.filter((asked) => !COUNTED_SINCE.has(asked.split("?")[0] ?? ""));
  expect(kept.length).toBeLessThan(all.length);
  const data = Object.fromEntries(kept.map((asked) => [asked, report.data[asked]]));
  const packed = gzipSync(JSON.stringify({ ...report, data }));
  const again = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, k, packed);
  return Buffer.concat([iv, Buffer.from(again)]);
}

test("a Report written before the newest answers were counted opens on every page, each drawing what it holds or saying what it lacks", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const made = spawnSync(
    join(root, "target/release/commitscape"),
    [
      "share",
      "--cache-dir",
      join(root, "target/site-e2e-share-cache"),
      "--yes",
      join(root, "fixtures/ownership"),
    ],
    {
      encoding: "utf8",
      env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
    },
  );
  const link = made.stdout.split("\n").find((l) => l.startsWith("http")) ?? "";
  const [address = "", fragment = ""] = link.trim().split("#");
  const key = new Uint8Array(Buffer.from(fragment, "base64url"));
  await page.route("**/api/shares/*", async (route) => {
    const answer = await route.fetch();
    const body = await asWrittenBefore(key, new Uint8Array(await answer.body()));
    await route.fulfill({ status: answer.status(), contentType: "application/octet-stream", body });
  });
  const thrown: string[] = [];
  page.on("pageerror", (e) => thrown.push(e.message));

  const before = /written before commitscape counted/;
  const pages: [string, RegExp][] = [
    ["overview", before],
    ["people", before],
    ["people&id=0", /does not keep the detail of this person/],
    ["activity", /commits/],
    ["commits", /^21 commits by \d+ (person|people)$/],
    ["risk", before],
    ["releases", /release/],
    ["vitals", before],
    ["deps", /This repository names no packages|without its dependencies/],
    ["universe", /This Report was written without it/],
  ];
  for (const [screen, words] of pages)
    await test.step(screen, async () => {
      await page.goto("about:blank");
      await page.goto(`${address}?screen=${screen}#${fragment}`);
      const main = page.getByRole("main");
      await expect(main.getByText(words).first()).toBeVisible({ timeout: 20_000 });
      await expect(main).not.toContainText(
        /could not be|did not load|Something went wrong|\bNaN\b|\bundefined\b/,
      );
    });
  expect(thrown).toEqual([]);
});
