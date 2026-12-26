import {
  sentryGlobalFunctionMiddleware,
  sentryGlobalRequestMiddleware,
} from "@sentry/tanstackstart-react";
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";

const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

const named = createMiddleware({ type: "function" }).server(
  async ({ next, method, serverFnMeta }) => {
    (await import("./server/telemetry")).nameServerFn(method, serverFnMeta.name);
    const done = (globalThis as any).__span?.("fn", serverFnMeta.name);
    try {
      return await next();
    } finally {
      done?.();
    }
  },
);

const kept = createMiddleware({ type: "function" }).server(
  async ({ next, method, data, serverFnMeta }) => {
    if (method !== "GET") return next();
    const [{ keptResult }, { getRequest }] = await Promise.all([
      import("./server/kept"),
      import("@tanstack/react-start/server"),
    ]);
    return keptResult(getRequest(), serverFnMeta.id, data, () => next());
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, sentryGlobalRequestMiddleware],
  functionMiddleware: [sentryGlobalFunctionMiddleware, named, kept],
}));
