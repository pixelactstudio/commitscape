import { expect, test } from "vite-plus/test";
import type { Digest } from "@commitscape/data";
import { hintOf, hookBody, hookKind } from "./digest-hooks";

test("only Slack and Discord incoming webhooks over https are taken", () => {
  expect(hookKind("https://hooks.slack.com/services/T000/B000/XXXX")).toBe("slack");
  expect(hookKind("https://discord.com/api/webhooks/123/abc-DEF_9")).toBe("discord");
  expect(hookKind("http://hooks.slack.com/services/T000/B000/XXXX")).toBeNull();
  expect(hookKind("https://hooks.slack.com.evil.example/services/T/B/X")).toBeNull();
  expect(hookKind("https://user:pw@hooks.slack.com/services/T/B/X")).toBeNull();
  expect(hookKind("https://hooks.slack.com:8443/services/T/B/X")).toBeNull();
  expect(hookKind("https://discord.com/api/webhooks/abc/def")).toBeNull();
  expect(hookKind("https://169.254.169.254/latest")).toBeNull();
  expect(hookKind("not a url")).toBeNull();
});

test("a webhook is shown again only by its host and last four characters", () => {
  expect(hintOf("https://hooks.slack.com/services/T000/B000/secretXYZW")).toBe(
    "hooks.slack.com/…XYZW",
  );
});

test("Slack is sent text and Discord content", () => {
  const d = {
    repo: "acme/rocket",
    from: 0,
    to: 604_799,
    latest: 0,
    commits: 1,
    bots: 0,
    people: 1,
    new_people: [],
    pulls: null,
    pulls_note: "Pull requests are not read for this repository yet.",
    releases: [],
    issues_note: "",
    vitals: { now: null, before: null, changes: [] },
  } satisfies Digest;
  const slack = JSON.parse(hookBody("slack", d, "https://site/page")) as { text: string };
  expect(slack.text.split("\n")[0]).toBe(
    "*acme/rocket: the week of 1970-01-01 to 1970-01-07, UTC*",
  );
  expect(slack.text).toContain("https://site/page");
  const discord = JSON.parse(hookBody("discord", d, "https://site/page")) as { content: string };
  expect(discord.content.split("\n")[0]).toBe(
    "**acme/rocket: the week of 1970-01-01 to 1970-01-07, UTC**",
  );
});
