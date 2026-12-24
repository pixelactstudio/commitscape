import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { day } from "../format";
import { endMoved, WindowMenu } from "./WindowMenu";

test("each end of the Window is a slider that says its date", () => {
  const html = renderToStaticMarkup(
    <WindowMenu
      spans={[]}
      value={null}
      onSpan={() => {}}
      history={{ firstDay: 20_000, days: Array.from({ length: 100 }, (_, i) => i % 5) }}
      range={{ from: 20_010, to: 20_050 }}
      onRange={() => {}}
    />,
  );
  expect(html.match(/type="range"/g)).toHaveLength(2);
  expect(html).not.toContain('tabindex="-1"');
  expect(html).toContain(`aria-label="Window starts" aria-valuetext="${day(20_010)}"`);
  expect(html).toContain(`aria-label="Window ends" aria-valuetext="${day(20_050)}"`);
});

test("an end never passes the other one", () => {
  expect(endMoved([10, 20], 0, 25)).toEqual([20, 20]);
  expect(endMoved([10, 20], 1, 5)).toEqual([10, 10]);
  expect(endMoved([10, 20], 0, 11)).toEqual([11, 20]);
});
