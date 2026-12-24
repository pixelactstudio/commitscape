import type { Query, QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { pack, unpack, type Packed } from "./packed";

type Left = { key: readonly unknown[]; href: string; at: number; bare?: true };

const INLINE_MOST = 8_000;
const SETTLING_MS = 50;

const kept = new WeakMap<QueryClient, string[]>();

const hrefOf = (query: Query): string | null =>
  typeof query.meta?.href === "string" ? query.meta.href : null;

/** Whether data is longer than `most` characters written out, told without writing it. */
export function longerThan(data: unknown, most: number): boolean {
  let left = most;
  const spend = (value: unknown): boolean => {
    if (typeof value === "string") left -= value.length + 3;
    else if (value === null || typeof value !== "object") left -= 4;
    else for (const inner of Object.values(value)) if (spend(inner)) return true;
    return left < 0;
  };
  return spend(data);
}

async function settled(client: QueryClient): Promise<void> {
  const asked = client
    .getQueryCache()
    .getAll()
    .flatMap((q) => (hrefOf(q) && q.state.status === "pending" && q.promise ? [q.promise] : []));
  if (asked.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enough = new Promise((done) => (timer = setTimeout(done, SETTLING_MS)));
  await Promise.race([Promise.allSettled(asked), enough]);
  clearTimeout(timer);
}

/** The addresses of the large answers the page being drawn on the server was drawn from and does not carry, for the browser to fetch beside its code. */
export const leftOut = (client: QueryClient): readonly string[] => kept.get(client) ?? [];

/**
 * Hands the answers a page was drawn with to the browser: the small ones in the page, each written
 * short, and of the large ones only where to read them. The browser reads those before it takes
 * the page over, so it draws the same.
 */
export function sendFirstView<TRouter extends AnyRouter>(
  router: TRouter,
  queryClient: QueryClient,
): void {
  const absent = new Set<string>();
  setupRouterSsrQueryIntegration({
    router,
    queryClient,
    dehydrateOptions: {
      serializeData: pack,
      shouldDehydrateQuery: (query) => !absent.has(query.queryHash),
    },
    hydrateOptions: {
      defaultOptions: { deserializeData: (sent: Packed) => unpack(sent) },
    },
  });
  const { dehydrate, hydrate } = router.options;
  if (router.isServer) {
    router.options.dehydrate = async () => {
      await settled(queryClient);
      const left: Left[] = [];
      for (const query of queryClient.getQueryCache().getAll()) {
        const href = hrefOf(query);
        if (!href || query.state.status !== "success") continue;
        if (!longerThan(query.state.data, INLINE_MOST)) continue;
        absent.add(query.queryHash);
        left.push({
          key: query.queryKey,
          href,
          at: query.state.dataUpdatedAt,
          ...(query.meta?.bare === true && { bare: true }),
        });
      }
      kept.set(
        queryClient,
        left.map((l) => l.href),
      );
      return { ...(await dehydrate?.()), ...(left.length > 0 && { left }) };
    };
    return;
  }
  router.options.hydrate = async (sent: { left?: Left[] }) => {
    await Promise.all(
      (sent.left ?? []).map(async ({ key, href, at, bare }) => {
        const answer = await fetch(href).catch(() => null);
        const data: unknown = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
        if (data !== undefined)
          queryClient.setQueryData(key, bare ? data : { data, error: null }, { updatedAt: at });
      }),
    );
    await hydrate?.(sent);
  };
}
