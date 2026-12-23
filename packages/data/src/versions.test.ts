import { expect, test } from "vite-plus/test";
import { fixedIn, upgradeStep } from "./versions";

test("the fix is the lowest version that closes every vulnerability with one", () => {
  const vulns = ["1.3.0", "1.10.1", null].map((fixed) => ({ fixed }));
  expect(fixedIn({ vulns })).toBe("1.10.1");
  expect(fixedIn({ vulns: [] })).toBeNull();
});

test("an upgrade is as large as the first number it changes, the one after a leading 0 being the major", () => {
  expect(upgradeStep("1.2.3", "2.0.0")).toBe("major");
  expect(upgradeStep("1.2.3", "v1.3.0")).toBe("minor");
  expect(upgradeStep("1.2.3", "1.2.4")).toBe("patch");
  expect(upgradeStep("0.17.0", "0.23.0")).toBe("major");
  expect(upgradeStep("0.17.0", "0.17.2")).toBe("minor");
  expect(upgradeStep("0.9.0", "1.0.0")).toBe("major");
  expect(upgradeStep("4.8.0-rc.2", "4.8.1")).toBe("patch");
});

test("a range, or a version that is not older, has no step", () => {
  for (const from of ["^1.2.0", ">=1.0, <2", "1.x", "*", "latest", "2.0.0", "3.1.0"])
    expect(upgradeStep(from, "2.0.0")).toBeNull();
});
