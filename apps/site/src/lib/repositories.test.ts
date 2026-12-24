import { expect, test } from "vite-plus/test";
import { closeRepositories } from "./repositories";

test("offers near names, the same owner first, and never the address asked for", () => {
  const repo = (owner: string, name: string, gone = false) => ({ owner, name, gone });
  const repos = [
    repo("northwind", "atlas"),
    repo("northwind", "atlas-cli"),
    repo("other", "atlas-cli"),
    repo("northwind", "ledger"),
    repo("northwind", "atlas-old", true),
    repo("northwind", "atlas-client"),
  ];
  expect(
    closeRepositories(repos, "northwind", "atlas-client").map((r) => `${r.owner}/${r.name}`),
  ).toEqual(["northwind/atlas-cli", "northwind/atlas", "other/atlas-cli"]);
  expect(closeRepositories(repos, "northwind", "zebra")).toEqual([]);
});
