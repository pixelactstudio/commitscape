import cluster from "node:cluster";
import * as Sentry from "@sentry/tanstackstart-react";

const processes = Number(process.env.SITE_PROCESSES || 1);

if (cluster.isPrimary && processes > 1) {
  let stopping = false;
  let running = 0;
  const start = () => {
    const from = Date.now();
    running += 1;
    cluster.fork().once("exit", () => {
      running -= 1;
      if (!stopping) setTimeout(start, Date.now() - from < 5_000 ? 1_000 : 0);
      else if (running === 0) process.exit(0);
    });
  };
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => {
      stopping = true;
      for (const worker of Object.values(cluster.workers)) worker?.process.kill(signal);
    });
  for (let i = 0; i < processes; i++) start();
  await new Promise(() => {});
}

const dsn = process.env.SENTRY_DSN;

const PLAIN_REPORTS = Symbol.for("commitscape.plain-reports");

function plain(report) {
  return globalThis[PLAIN_REPORTS]?.(report) ?? report;
}

function expected(error) {
  if (!error || typeof error !== "object") return false;
  if (error.name === "SiteError" && typeof error.status === "number" && error.status < 500)
    return true;
  return error.message === "aborted" && error.code === "ECONNRESET";
}

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? "production",
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeSend: (event, hint) => (expected(hint.originalException) ? null : plain(event)),
    beforeSendSpan: plain,
  })?.on("createDsc", (dsc) => {
    delete dsc.transaction;
  });
}
