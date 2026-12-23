import { expect, test } from "vite-plus/test";
import { parseSearch } from "./search-params";

test("a tag or the start of a hash that looks like a number is kept as it is written", () => {
  expect({ ...parseSearch("?tag=2.10&sha=7e12345&id=3&q=%221.0%22&on=true&find=a%20b") }).toEqual({
    tag: "2.10",
    sha: "7e12345",
    id: 3,
    q: "1.0",
    on: true,
    find: "a b",
  });
});
