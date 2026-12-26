import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Plus } from "@untitledui/icons";
import { PRODUCT } from "@commitscape/data";
import { HomeView } from "@commitscape/ui";
import { Button, useNow, useSiteParts } from "@commitscape/ui/ds";
import { YouSpace } from "#/components/YouSpace";
import { setNeedDone } from "#/functions/dashboard";
import { useHydrated } from "#/lib/hydrated";
import {
  dashboardQuery,
  latelyQuery,
  myRepositoriesQuery,
  needsQuery,
  personDaysQuery,
} from "#/lib/queries";
import { youSearch } from "#/lib/you-span";

type Part = "needs" | "lately" | "repositories" | "days";

const SETTLE = 400;

export const Route = createFileRoute("/dashboard")({
  staticData: { frame: "you" },
  validateSearch: youSearch,
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/dashboard" } });
  },
  loader: async ({ context }) => {
    const client = context.queryClient;
    const login = context.user?.login;
    void client.prefetchQuery(dashboardQuery());
    const listed = client.prefetchQuery(myRepositoriesQuery());
    const asked: [Part, Promise<unknown>, readonly unknown[]][] = [
      ["needs", client.prefetchQuery(needsQuery()), needsQuery().queryKey],
      ["lately", client.prefetchQuery(latelyQuery()), latelyQuery().queryKey],
      ["repositories", listed, myRepositoriesQuery().queryKey],
      ...(login
        ? [
            [
              "days",
              client.prefetchQuery(personDaysQuery(login)),
              personDaysQuery(login).queryKey,
            ] as [Part, Promise<unknown>, readonly unknown[]],
          ]
        : []),
    ];
    const done = new Set<Part>();
    const settled = asked.map(([part, answer, key]) =>
      answer.then(() => {
        if (client.getQueryData(key) !== undefined) done.add(part);
      }),
    );
    if (typeof window === "undefined") await listed;
    await Promise.race([Promise.all(settled), new Promise<void>((go) => setTimeout(go, SETTLE))]);
    return { drawn: [...done] };
  },
  head: () => ({ meta: [{ title: `Home · ${PRODUCT}` }] }),
  component: Home,
});

const listen = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

const useOnline = () =>
  useSyncExternalStore(
    listen,
    () => navigator.onLine,
    () => true,
  );

function Home() {
  const { user } = Route.useRouteContext();
  const { drawn } = Route.useLoaderData();
  const now = useNow();
  const login = user?.login ?? null;
  const hydrated = useHydrated();
  const online = useOnline();
  const queryClient = useQueryClient();
  const { add } = useSiteParts();
  const needs = useQuery(needsQuery());
  const lately = useQuery(latelyQuery());
  const repositories = useQuery(myRepositoriesQuery());
  const days = useQuery({ ...personDaysQuery(login ?? ""), enabled: login !== null });
  const done = useMutation({
    mutationFn: (mark: { key: string; done: boolean }) => setNeedDone({ data: mark }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: needsQuery().queryKey }),
  });
  const seen = (part: Part) => hydrated || drawn.includes(part);
  return (
    <YouSpace
      title="Home"
      actions={
        <>
          {hydrated && (
            <span className="type-small-13 text-tertiary max-sm:hidden">
              {new Date(now * 1000).toLocaleDateString("en-GB", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </span>
          )}
          {add && (
            <Button icon={Plus} href={add.href}>
              {add.label}
            </Button>
          )}
        </>
      }
    >
      <HomeView
        login={login}
        now={hydrated ? now : null}
        needs={seen("needs") ? (needs.data ?? null) : null}
        needsFailed={needs.isError}
        lately={seen("lately") ? (lately.data ?? null) : null}
        latelyFailed={lately.isError}
        repositories={seen("repositories") ? (repositories.data ?? null) : null}
        repositoriesFailed={repositories.isError}
        days={seen("days") ? (days.data ?? null) : null}
        daysFailed={days.isError}
        offline={hydrated && !online}
        onDone={(key, mark) => done.mutateAsync({ key, done: mark })}
        onRetry={() => {
          void needs.refetch();
          void lately.refetch();
          void repositories.refetch();
          void days.refetch();
        }}
      />
    </YouSpace>
  );
}
