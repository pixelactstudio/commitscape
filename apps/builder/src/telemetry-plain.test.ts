import * as Sentry from "@sentry/node";
import { expect, test } from "vite-plus/test";
import { log, PLAIN } from "./telemetry";

test("Sentry is never told the name of a repository, in an error, a span or a line of the log", async () => {
  const sent: unknown[] = [];
  Sentry.init({
    dsn: "https://public@o0.ingest.sentry.io/0",
    tracesSampleRate: 1,
    transport: () => ({
      send: async (envelope) => (sent.push(envelope), {}),
      flush: async () => true,
    }),
    ...PLAIN,
  });
  Sentry.startSpan(
    {
      name: "GET https://api.github.com/repos/acme/payroll",
      attributes: { "url.full": "https://api.github.com/repos/acme/payroll/pulls" },
    },
    () => {
      log("build b1 acme/payroll: its head has not moved");
      Sentry.captureException(new Error("could not clone https://github.com/acme/payroll.git"));
    },
  );
  await Sentry.flush(2000);
  const text = JSON.stringify(sent);
  expect(text).toContain("its head has not moved");
  expect(text).toContain("could not clone https://github.com/");
  expect(text).toContain("GET https://api.github.com/");
  expect(text).not.toMatch(/acme|payroll/);
});
