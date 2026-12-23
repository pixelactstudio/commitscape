import { describe, expect, it } from "vite-plus/test";
import type { NeedItem } from "@commitscape/data";
import { waitHeadline, waitWords } from "./waitWords";

describe("what waits for a person", () => {
  it("sends a file whose owner left to that file", () => {
    const item: NeedItem = {
      kind: "hotspot",
      key: "h",
      repo: "northwind/atlas",
      path: "server/auth/session.ts",
      owner: "Tomás Ruiz",
      ownerLast: null,
      yours: 6,
      commits: 22,
      at: null,
    };
    const wait = waitWords(item);
    expect(wait.title).toBe("server/auth/session.ts lost its main owner");
    expect(wait.reason).toBe("Tomás Ruiz has gone. You made 6 of its last 22 commits.");
    expect(wait.action.href.startsWith("/gh/northwind/atlas?")).toBe(true);
    expect(new URL(wait.action.href, "http://x").searchParams.get("code")).toBe(item.path);
  });

  it("says so when a vulnerability has no fix", () => {
    const wait = waitWords({
      kind: "vulnerable",
      key: "v",
      repo: "a/b",
      name: "left-pad",
      ecosystem: "npm",
      version: null,
      severity: "high",
      fixed: null,
      advisories: 1,
      at: null,
    });
    expect(wait.reason).toBe("No fix is out yet.");
  });

  it("counts one thing and many", () => {
    expect(waitHeadline(0)).toBe("Nothing waits for you");
    expect(waitHeadline(1)).toBe("One thing waits for you");
    expect(waitHeadline(3)).toBe("3 things wait for you");
  });
});
