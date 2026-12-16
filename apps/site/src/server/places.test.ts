import { expect, test } from "vite-plus/test";
import { activeLogins, placesOf } from "./places";

test("only Active people with a login are asked, most commits first", () => {
  const people = {
    people: [
      { person: { login: "ada" }, state: "active", commits: 3 },
      { person: { login: "bob" }, state: "gone", commits: 50 },
      { person: { login: "cy" }, state: "active", commits: 9 },
      { person: { login: null }, state: "active", commits: 99 },
      { person: { login: "renovate[bot]" }, state: "active", commits: 70 },
    ],
  };
  expect(activeLogins(people)).toEqual(["cy", "ada"]);
  expect(activeLogins(people, 1)).toEqual(["cy"]);
  expect(activeLogins(null)).toEqual([]);
});

test("a company or place is named only when two or more people give it", () => {
  const places = placesOf(
    5,
    [
      { company: "@acme", location: "Berlin" },
      { company: "Acme ", location: "berlin" },
      { company: "Solo Inc", location: "Lisbon" },
      { company: null, location: "" },
    ],
    null,
  );
  expect(places.companies).toEqual([{ name: "acme", people: 2 }]);
  expect(places.other_companies).toBe(1);
  expect(places.no_company).toBe(1);
  expect(places.locations).toEqual([{ name: "Berlin", people: 2 }]);
  expect(places.other_locations).toBe(1);
  expect(places.no_location).toBe(1);
  expect(places.people).toBe(5);
  expect(places.read).toBe(4);
});
