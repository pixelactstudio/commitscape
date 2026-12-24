import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { ProofOwners } from "./ProofOwners";
import type { RepositoryRow } from "./owners";

const many = (owner: string, n: number, on = true): RepositoryRow[] =>
  Array.from({ length: n }, (_, i) => ({
    repo: `${owner}/repo-${i}`,
    private: i % 2 === 0,
    count: i % 5,
    on,
  }));

const html = (rows: RepositoryRow[]) =>
  renderToStaticMarkup(<ProofOwners repositories={rows} onRepositories={() => {}} />);

test("an owner with more than a few repositories is one closed row, and its repositories are not drawn", () => {
  const out = html([...many("big", 578), ...many("tiny", 2)]);
  expect(out).toContain('aria-expanded="false"');
  expect(out).toContain("578 repositories");
  expect(out).not.toContain("repo-577");
  expect(out).not.toContain("big/repo-3");
});

test("an owner with a few repositories is open, and shows each by its name alone", () => {
  const out = html([...many("small", 3), ...many("other", 9)]);
  expect(out).toContain('aria-expanded="true"');
  expect(out).toContain(">repo-2<");
  expect(out).not.toContain(">small/repo-2<");
});

test("a person with one repository in an owner sees its whole name on one row", () => {
  const out = html([{ repo: "acme/ownership", private: false, count: 3, on: true }]);
  expect(out).toContain("acme/ownership");
  expect(out).not.toContain("aria-expanded");
});

test("a find field comes when there are many repositories, and not before", () => {
  expect(html(many("a", 9))).toContain("Find a repository");
  expect(html(many("a", 8))).not.toContain("Find a repository");
});

test("six hundred repositories are drawn at once, fast", () => {
  const rows = [...many("one", 300), ...many("two", 200), ...many("three", 100)];
  const started = performance.now();
  const out = html(rows);
  expect(performance.now() - started).toBeLessThan(500);
  expect((out.match(/<li/g) ?? []).length).toBeLessThan(10);
});
