import { describe, expect, it } from "vite-plus/test";
import { copyFoot } from "./model";

const at = Date.UTC(2026, 11, 10, 14, 2) / 1000;

describe("the line under a Copy", () => {
  it("names the day it was made", () => {
    expect(copyFoot({ kind: "profile", at, takenOut: 0 })).toBe(
      "Public work only, as it was on 10 December 2026.",
    );
  });

  it("speaks of both in a Versus and says what was left out since", () => {
    expect(copyFoot({ kind: "versus", at, takenOut: 1 })).toBe(
      "Public work of both, as it was on 10 December 2026. One repository in it is no longer public and left out.",
    );
  });
});
