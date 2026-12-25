import { expect, test, vi } from "vite-plus/test";
import { placeLateParts, screenAt } from "./takeover";

test("the screen a page draws its Report with is told from its address", () => {
  expect(screenAt("/gh/acme/ownership", "?screen=code")?.screen).toBe("code");
  expect(screenAt("/s/abc", "")?.screen).toBe("overview");
  expect(screenAt("/u/alice/acme/ownership", "")?.screen).toBe("people");
  for (const path of ["/u/alice", "/u/alice/work/abc", "/gh/acme/ownership/copy/abc", "/dashboard"])
    expect(screenAt(path, "")).toBeNull();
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
