import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { Refreshing, WaitingPane } from "./waiting";

test("a pane that waits has its final height and says what it reads with a count", () => {
  const html = renderToStaticMarkup(
    <WaitingPane height={320} words="Reading pull requests" done={1200} total={12000} />,
  );
  expect(html).toContain("height:320px");
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain("Reading pull requests: 1,200 of 12,000");
  expect(html).toContain("wait-sign-late");
});

test("a count without a total says so far", () => {
  const html = renderToStaticMarkup(<WaitingPane height="12rem" done={40} />);
  expect(html).toContain("Reading from GitHub: 40 so far");
});

test("an answer that is not being replaced shows no sign", () => {
  const html = renderToStaticMarkup(
    <Refreshing busy>
      <p>old</p>
    </Refreshing>,
  );
  expect(html).toContain("<p>old</p>");
  expect(html).toContain('data-stale="false"');
  expect(html).not.toContain("data-wait-mark");
});
