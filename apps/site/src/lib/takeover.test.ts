import { loadRoute } from "@commitscape/ui";
import type { AnyRouter } from "@tanstack/react-router";
import { createElement, Suspense, use } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, test, vi } from "vite-plus/test";
import { beforeTakeover, placeLateParts, screenAt } from "./takeover";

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

test("React's script still holds late parts back under the names read here", async () => {
  let come: (words: string) => void = () => {};
  const late = new Promise<string>((done) => {
    come = done;
  });
  const Late = () => use(late);
  const page = createElement(Suspense, null, createElement(Late));
  const stream = (await renderToReadableStream(page)).getReader();
  await stream.read();
  come("late");
  let sent = "";
  for (let part = await stream.read(); !part.done; part = await stream.read())
    sent += new TextDecoder().decode(part.value);
  expect(sent).toContain("$RB=[]");
  expect(sent).toContain("$RV=function");
});
