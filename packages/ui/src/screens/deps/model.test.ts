import { expect, test } from "vite-plus/test";
import type { Dependencies, Dependency } from "@commitscape/data";
import {
  behindLine,
  filterDeps,
  fixCommand,
  lead,
  levelOf,
  managerOf,
  moreWords,
  reasonLine,
  terraceTitle,
  tally,
} from "./model";

const dep = (over: Partial<Dependency> = {}): Dependency => ({
  ecosystem: "npm",
  name: "left-pad",
  wanted: "^1.0.0",
  resolved: "1.2.0",
  used_at: null,
  dev: false,
  manifests: ["package.json"],
  latest: "3.0.0",
  latest_at: 0,
  behind: {
    level: "major",
    exact: true,
    majors: 2,
    minors: 0,
    patches: 0,
    releases: 4,
    days: 1200,
  },
  licence: null,
  downloads: null,
  downloads_days: null,
  deprecated: false,
  deprecation: null,
  pinned: null,
  vulns: [],
  repo: null,
  archived: null,
  last_commit: null,
  maintainers: null,
  bus_factor: null,
  sampled: false,
  status: "healthy",
  priority: "plan",
  reasons: ["majors_behind"],
  git: null,
  ...over,
});

const vuln = (fixed: string | null) => ({
  id: "GHSA",
  aliases: [],
  summary: null,
  severity: "high" as const,
  score: null,
  fixed,
  published: null,
});

test("a package says how far behind it is and why it needs somebody", () => {
  expect(levelOf(dep())).toBe("majors");
  expect(behindLine(dep())).toBe("4 releases, 1,200 days");
  expect(reasonLine(dep())).toBe("Two major versions behind");
  expect(reasonLine(dep({ vulns: [vuln("1.3.0")] }))).toBe("A known vulnerability, high severity");
});

test("the fix is the lowest version that closes every vulnerability", () => {
  const hit = dep({ vulns: [vuln("1.3.0"), vuln("1.10.1"), vuln(null)] });
  expect(fixCommand(hit)).toBe("npm install left-pad@1.10.1");
  expect(fixCommand(dep())).toBe("npm install left-pad@3.0.0");
  expect(fixCommand(dep({ ecosystem: "cargo", vulns: [vuln("1.3.0")] }))).toBe(
    "cargo update left-pad --precise 1.3.0",
  );
});

test("the fix is written for the package manager of the nearest lockfile", () => {
  const files = new Set(["pnpm-lock.yaml", "web/bun.lock", "cli/yarn.lock"]);
  const at = (manifest: string) => managerOf(dep({ manifests: [manifest] }), files);
  expect(
    ["package.json", "apps/a/package.json", "web/package.json", "cli/package.json"].map(at),
  ).toEqual(["pnpm", "pnpm", "bun", "yarn"]);
  expect(managerOf(dep(), new Set())).toBe("npm");
  const dev = dep({ dev: true });
  expect(fixCommand(dev, "pnpm")).toBe("pnpm add -D left-pad@3.0.0");
  expect(fixCommand(dev, "yarn")).toBe("yarn add -D left-pad@3.0.0");
  expect(fixCommand(dev, "bun")).toBe("bun add -d left-pad@3.0.0");
  expect(fixCommand(dep(), null)).toBeNull();
});

test("no command is offered for a name or version a shell would read as something else", () => {
  expect(fixCommand(dep({ name: "a;rm -rf ~" }))).toBeNull();
  expect(fixCommand(dep({ latest: "3.0.0 && curl x | sh" }))).toBeNull();
  expect(fixCommand(dep({ name: "-g" }))).toBeNull();
  expect(fixCommand(dep({ deprecated: true }))).toBeNull();
});

test("the address keeps what it names", () => {
  const list = [dep(), dep({ name: "react", dev: true, priority: "fine" })];
  expect(filterDeps(list, { prio: "plan" }).map((d) => d.name)).toEqual(["left-pad"]);
  expect(filterDeps(list, { use: "dev" }).map((d) => d.name)).toEqual(["react"]);
  expect(filterDeps(list, { level: "majors", find: "PAD" }).map((d) => d.name)).toEqual([
    "left-pad",
  ]);
  expect(moreWords(list)).toBe("2 more, all but 1 fine");
  expect(terraceTitle(tally(list))).toBe(
    "None is on its latest version, 2 are a major version or more behind",
  );
});

test("the finding never says nothing is needed when a registry gave no answer", () => {
  const current = dep({ priority: "fine", behind: { ...dep().behind, level: "minor", majors: 0 } });
  const of = (unanswered: number) =>
    lead(
      {
        osv: "read",
        read_at: 0,
        manifests: ["package.json"],
        packages: [current, dep({ name: "right-pad", priority: "unknown" })],
        summary: { unanswered },
      } as Dependencies,
      0,
    );
  expect(of(0).title).toBe("None of your 2 packages needs you");
  expect(of(1).title).toBe("None of your 2 packages is known to need you");
  expect(of(1).note).toContain("1 package got no answer from its registry or GitHub");
  expect(of(2)).toMatchObject({ title: "No answer for 2 of 2 packages", retry: true });
});
