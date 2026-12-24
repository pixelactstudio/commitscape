import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { readAgo, ServerClockContext, useNow } from "./now";

test("how long ago a Report was read: minutes and hours, days, then the date", () => {
  const now = Date.UTC(2026, 11, 24, 12) / 1000;
  expect(readAgo(now, now - 20)).toBe("1 minute ago");
  expect(readAgo(now, now - 16 * 60)).toBe("16 minutes ago");
  expect(readAgo(now, now - 3 * 3600)).toBe("3 hours ago");
  expect(readAgo(now, now - 2 * 86_400)).toBe("2 days ago");
  expect(readAgo(now, now - 40 * 86_400)).toMatch(/^on /);
});

test("the page draws the time the server hands it, whatever the clock of the machine says", () => {
  const served = 1_800_000_000;
  function Clock() {
    return <p>{useNow()}</p>;
  }
  expect(
    renderToStaticMarkup(
      <ServerClockContext value={served}>
        <Clock />
      </ServerClockContext>,
    ),
  ).toBe(`<p>${served}</p>`);
});
