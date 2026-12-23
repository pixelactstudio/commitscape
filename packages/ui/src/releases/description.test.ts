import { expect, test } from "vite-plus/test";
import { leadOf, saidOf, underNote, withWords } from "./description";

test("the lead is the paragraphs before the lists, without the headings over them", () => {
  const body = [
    "<!-- made by a tool -->",
    "## Highlights",
    "The manifest is now split by route.",
    "",
    "Actions accept files.",
    "",
    "## Fixes",
    "- One (#1)",
  ].join("\r\n");
  expect(leadOf(body)).toEqual({
    lead: "The manifest is now split by route.\n\nActions accept files.",
    more: true,
  });
});

test("a description of lists alone has no lead, and one of words alone has no more", () => {
  expect(leadOf("## What's Changed\n* One by @a in https://x/pull/1")).toEqual({
    lead: "",
    more: true,
  });
  expect(leadOf("This release fixes:\n\n- One")).toEqual({ lead: "", more: true });
  expect(leadOf("Small fixes.\n\n**Full Changelog**: https://x/compare/a...b")).toEqual({
    lead: "Small fixes.",
    more: false,
  });
  expect(leadOf("Small fixes.\n- One\n- Two")).toEqual({ lead: "Small fixes.", more: true });
  expect(leadOf("")).toEqual({ lead: "", more: false });
});

test("each item that names one pull request keeps its words", () => {
  const said = saidOf(
    [
      "- **Split manifests**: a page asks for its own ([#12](https://x/pull/12) by @ana and @bo)",
      "- [#13](https://x/pull/13) [`abc1234`](https://x/commit/abc1234) Thanks [@cy](https://x/cy)! - Take files",
      "  as a stream.",
      "* Two at once (#14, #15)",
      "* Named by the tool by @bot[bot] in https://github.com/x/y/pull/16",
      "A paragraph with #17",
    ].join("\n"),
  );
  expect([...said]).toEqual([
    [12, "Split manifests: a page asks for its own"],
    [13, "Take files as a stream."],
    [16, "Named by the tool"],
  ]);
});

test("under a note stands only what its title does not say", () => {
  expect(underNote("Split manifests", "Split manifests: a page asks for its own")).toBe(
    "A page asks for its own",
  );
  expect(underNote("Take files", "feat(actions): take files")).toBeNull();
  expect(underNote("Take the files", "Files")).toBeNull();
  expect(underNote("Fix stale closure", "A callback no longer sees old state")).toBe(
    "A callback no longer sees old state",
  );
  expect(underNote("Take file", "Take files now")).toBe("Take files now");
  expect(underNote("Take files", undefined)).toBeNull();
  expect(underNote("Take files", "x ".repeat(400))).toHaveLength(300);
});

test("names and code in an item stay whole", () => {
  expect(saidOf("- Rename `snake_case` to *camel* in src/*.ts (#9)").get(9)).toBe(
    "Rename snake_case to camel in src/*.ts",
  );
});

test("the notes carry the words of the description, and stay as they are without one", () => {
  const groups = [
    {
      title: "New",
      count: "2 features",
      items: [
        { title: "Take files", pull: 13, by: null },
        { title: "No pull request", pull: null, by: null },
      ],
    },
  ];
  expect(withWords(groups, null)).toBe(groups);
  expect(withWords(groups, "- Take files: as a stream (#13)")[0]?.items).toEqual([
    { title: "Take files", pull: 13, by: null, words: "As a stream" },
    { title: "No pull request", pull: null, by: null },
  ]);
});
