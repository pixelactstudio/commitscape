import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { WindowButton } from "./WindowButton";
import { Opening, Waking } from "./Waking";

test("a button nobody has used is drawn with nothing behind it, and says what it opens", () => {
  let fetched = 0;
  const html = renderToStaticMarkup(
    <Waking
      has="menu"
      face={<WindowButton label="12 months" />}
      load={async () => {
        fetched += 1;
      }}
    >
      {() => <p>the menu</p>}
    </Waking>,
  );
  expect(html).toContain('aria-haspopup="menu" aria-expanded="false"');
  expect(html).toContain("12 months");
  expect(html).not.toContain("the menu");
  expect(fetched).toBe(0);
});

test("what opens over the page is not drawn before it is wanted, and is put there shut", () => {
  const drawn = (open: boolean) =>
    renderToStaticMarkup(<Opening open={open}>{(now) => <p>{now ? "open" : "shut"}</p>}</Opening>);
  expect(drawn(false)).toBe("");
  expect(drawn(true)).toContain("shut");
});
