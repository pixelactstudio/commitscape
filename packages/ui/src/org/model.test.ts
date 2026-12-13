import { expect, test } from "vite-plus/test";
import type { Org } from "@commitscape/data";
import fixture from "./fixtures/org.json";
import { orderOf, orgCounts, orgRows, orgStatusOf, searchOf, statusCounts } from "./model";

const org = fixture.org as Org;

const names = (order: Parameters<typeof orgRows>[1]) => orgRows(org, order).map((r) => r.name);

test("a row's Status is Archived over its history's, and Not read without Vitals", () => {
  expect(org.rows.map(orgStatusOf)).toEqual(["active", "quiet", "archived", "active", "unread"]);
  expect(orgCounts(org)).toEqual({ all: 5, active: 2, quiet: 1, other: 2 });
  expect(statusCounts(org)).toEqual({ active: 2, quiet: 1, abandoned: 0, archived: 1, unread: 1 });
});

test("rows sort by a column with unread ones last either way, and filter by Status", () => {
  expect(names({ show: "all", sort: "commits", down: true })).toEqual([
    "rockets",
    "boosters",
    "engines",
    "fuel",
    "vault",
  ]);
  expect(names({ show: "all", sort: "commits", down: false })).toEqual([
    "engines",
    "fuel",
    "boosters",
    "rockets",
    "vault",
  ]);
  expect(names({ show: "all", sort: "name", down: false })).toEqual([
    "boosters",
    "engines",
    "fuel",
    "rockets",
    "vault",
  ]);
  expect(names({ show: "all", sort: "last", down: true })).toEqual([
    "rockets",
    "vault",
    "boosters",
    "fuel",
    "engines",
  ]);
  expect(names({ show: "active", sort: "status", down: true })).toEqual(["boosters", "rockets"]);
  expect(names({ show: "other", sort: "name", down: false })).toEqual(["engines", "vault"]);
});

test("the address keeps only what differs from the default order", () => {
  expect(searchOf(orderOf({}))).toEqual({ show: undefined, sort: undefined, dir: undefined });
  expect(orderOf({ sort: "name" })).toEqual({ show: "all", sort: "name", down: false });
  expect(orderOf(searchOf({ show: "other", sort: "bus", down: false }))).toEqual({
    show: "other",
    sort: "bus",
    down: false,
  });
  expect(orderOf({ show: "nonsense", sort: "nope", dir: "sideways" })).toEqual({
    show: "all",
    sort: "commits",
    down: true,
  });
});
