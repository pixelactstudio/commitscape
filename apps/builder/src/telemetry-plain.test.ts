import * as Sentry from "@sentry/node";
import { expect, test } from "vite-plus/test";
import { log, startSentry } from "./telemetry";

const NAME = ["ac", "me/pay", "roll"].join("");

test("Sentry is never told the name of a repository, in an error, a span or a line of the log", async () => {
  const sent: unknown[] = [];
  startSentry({
    dsn: "https://public@o0.ingest.sentry.io/0",
    tracesSampleRate: 1,
    transport: () => ({
      send: async (envelope) => (sent.push(envelope), {}),
      flush: async () => true,
    }),
  });
  Sentry.startSpan(
    {
      name: `GET https://api.github.com/repos/${NAME}`,
      attributes: { "url.full": `https://api.github.com/repos/${NAME}/pulls` },
    },
    () => {
      log(`build b1 ${NAME}: its head has not moved`);
      Sentry.captureException(new Error(`could not clone https://github.com/${NAME}.git`));
    },
  );
  await Sentry.flush(2000);
  const text = JSON.stringify(sent);
  expect(text).toContain("its head has not moved");
  expect(text).toContain("could not clone https://github.com/");
  expect(text).toContain("GET https://api.github.com/");
  expect(text).toContain('"trace":{');
  expect(text).not.toMatch(/acme|payroll/);
});
