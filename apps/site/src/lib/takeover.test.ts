import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { loadRoute } from "@commitscape/ui";
import type { AnyRouter } from "@tanstack/react-router";
import { expect, test, vi } from "vite-plus/test";
import { beforeTakeover, placeLateParts, screenAt, screenFiles } from "./takeover";

vi.mock("@commitscape/ui", async (original) => ({
  ...(await original<typeof import("@commitscape/ui")>()),
  loadRoute: vi.fn(async () => undefined),
}));

test("the screen a page draws its Report with is told from its address", () => {
  expect(screenAt("/gh/acme/ownership", "?screen=code")?.screen).toBe("code");
  expect(screenAt("/s/abc", "")?.screen).toBe("overview");
  expect(screenAt("/u/alice/acme/ownership", "")?.screen).toBe("people");
  for (const path of ["/u/alice", "/u/alice/work/abc", "/gh/acme/ownership/copy/abc", "/dashboard"])
    expect(screenAt(path, "")).toBeNull();
});

test("a page names the files of the screen it draws, each once", () => {
  const files = {
    "screens/Overview.tsx": ["/assets/overview.js"],
    "screens/Terrain.tsx": ["/assets/terrain.js", "/assets/shared.js"],
    "terrain/Stage.tsx": ["/assets/shared.js"],
  };
  expect(screenFiles("/gh/acme/ownership", "", files)).toEqual(["/assets/overview.js"]);
  expect(screenFiles("/gh/acme/ownership", "?screen=universe", files)).toEqual([
    "/assets/terrain.js",
    "/assets/shared.js",
  ]);
  expect(screenFiles("/dashboard", "", files)).toEqual([]);
});

test("the screen's code is fetched only where the server drew a Report", async () => {
  const takeOver = async (drawn: object | null) => {
    vi.stubGlobal("document", { querySelector: () => drawn });
    vi.stubGlobal("window", {});
    const router = { options: {} } as AnyRouter;
    beforeTakeover(router, { pathname: "/gh/acme/ownership", search: "" } as Location);
    await router.options.hydrate?.(undefined);
    vi.unstubAllGlobals();
  };
  await takeOver(null);
  expect(loadRoute).not.toHaveBeenCalled();
  await takeOver({});
  expect(loadRoute).toHaveBeenCalled();
});

test("parts sent late and still held back are put in place", () => {
  const $RV = vi.fn();
  placeLateParts({ $RV });
  placeLateParts({ $RB: [], $RV });
  expect($RV).not.toHaveBeenCalled();
  const $RB = [{}, {}];
  placeLateParts({ $RB, $RV });
  expect($RV).toHaveBeenCalledExactlyOnceWith($RB);
});

test("React's script still holds late parts back under the names read here", () => {
  const pkg = createRequire(import.meta.url).resolve("react-dom/package.json");
  const server = readFileSync(
    join(dirname(pkg), "cjs/react-dom-server.node.production.js"),
    "utf8",
  );
  expect(server).toContain("$RB=[]");
  expect(server).toContain("$RV=function");
});
