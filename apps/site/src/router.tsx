import * as Sentry from "@sentry/tanstackstart-react";
import { QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { NotFound, PageError, PageSkeleton } from "./components/States";
import { parseSearch } from "./lib/search-params";
import { isTokenLost, TOKEN_LOST_KEY } from "./lib/token-lost";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: (failures, e) => failures < 1 && !isTokenLost(e) },
    },
    queryCache: new QueryCache({
      onError: (e) => {
        if (isTokenLost(e)) queryClient.setQueryData(TOKEN_LOST_KEY, true);
      },
    }),
  });
  const router = createRouter({
    routeTree,
    parseSearch,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultPendingMs: 400,
    defaultPendingMinMs: 300,
    defaultPendingComponent: PageSkeleton,
    defaultErrorComponent: PageError,
    defaultNotFoundComponent: NotFound,
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  if (!router.isServer && Sentry.getClient())
    Sentry.addIntegration(Sentry.tanstackRouterBrowserTracingIntegration(router));
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
