import { expect, test } from "vite-plus/test";
import { safeHref } from "./link";

test("an address that would run what it holds is dropped, however it is written", () => {
  for (const href of [
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "java\tscript:alert(1)",
    "vbscript:x",
    "data:text/html,<script>x</script>",
    "data: text/html,x",
  ])
    expect(safeHref(href)).toBeUndefined();
});

test("every other address stays as it was written", () => {
  for (const href of [
    "/gh/acme/one?screen=people",
    "#main",
    "?id=3",
    "https://github.com/acme/one",
    "mailto:somebody@example.com",
    "releases/1",
    "data:image/svg+xml,x",
    "http://[",
  ])
    expect(safeHref(href)).toBe(href);
});
