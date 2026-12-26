import { expect, test } from "vite-plus/test";
import { placeOf } from "./follow-links";

test("an address of the Site is asked for as a path, a search and a place on the page", () => {
  expect(placeOf("/gh/acme/one?screen=people&id=3&q=007#top")).toEqual({
    to: "/gh/acme/one",
    search: { screen: "people", id: 3, q: "007" },
    hash: "top",
  });
  expect(placeOf("/dashboard")).toEqual({ to: "/dashboard", search: {}, hash: undefined });
});

test("files, API routes, places on this page and other sites stay plain links", () => {
  for (const href of [
    "/api/cards/site/preview.png",
    "//example.com/x",
    "https://github.com/acme/one",
    "#main",
    "?screen=people",
    "",
    null,
  ])
    expect(placeOf(href)).toBeNull();
});
