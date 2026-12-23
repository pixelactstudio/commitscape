import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { wayBack } from "./way-back";

beforeEach(() => {
  vi.stubGlobal("window", {});
  wayBack("/dashboard");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the repository a reader leaves for a person's page stays the way back on people's pages", () => {
  expect(wayBack("/gh/acme/rocket?screen=people")).toBeNull();
  expect(wayBack("/u/alice")).toBe("acme/rocket");
  expect(wayBack("/u/alice/work")).toBe("acme/rocket");
  expect(wayBack("/org/acme")).toBe("acme/rocket");
});

test("any other page, or a repository, ends it", () => {
  wayBack("/gh/acme/rocket");
  wayBack("/u/alice");
  expect(wayBack("/dashboard")).toBeNull();
  expect(wayBack("/u/bob")).toBeNull();
  wayBack("/gh/acme/engines");
  expect(wayBack("/u/bob")).toBe("acme/engines");
  expect(wayBack("/gh/acme/engines")).toBeNull();
});

test("a person's page opened from nowhere has no way back, and the server has none", () => {
  expect(wayBack("/u/alice")).toBeNull();
  vi.stubGlobal("window", undefined);
  expect(wayBack("/u/alice")).toBeNull();
});
