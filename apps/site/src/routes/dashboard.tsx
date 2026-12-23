import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Plus } from "@untitledui/icons";
import { PRODUCT } from "@commitscape/data";
import { HomeView } from "@commitscape/ui";
import { Button, useSiteParts } from "@commitscape/ui/ds";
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

export const Route = createFileRoute("/dashboard")({
  staticData: { frame: "you" },
  validateSearch: youSearch,
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/dashboard" } });
  },
  loader: async ({ context }) => {
    void context.queryClient.prefetchQuery(dashboardQuery());
    void context.queryClient.prefetchQuery(needsQuery());
    if (context.user?.login)
      void context.queryClient.prefetchQuery(personDaysQuery(context.user.login));
    const atOnce = Promise.all([
      context.queryClient.prefetchQuery(latelyQuery()),
      context.queryClient.prefetchQuery(myRepositoriesQuery()),
    ]);
    if (typeof window === "undefined") await atOnce;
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
  const now = hydrated ? Math.floor(Date.now() / 1000) : null;
  return (
    <YouSpace
      title="Home"
      actions={
        <>
          {hydrated && (
            <span className="type-small-13 text-tertiary max-sm:hidden">
              {new Date().toLocaleDateString("en-GB", {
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
        now={now}
        needs={hydrated ? (needs.data ?? null) : null}
        needsFailed={needs.isError}
        lately={lately.data ?? null}
        latelyFailed={lately.isError}
        repositories={repositories.data ?? null}
        repositoriesFailed={repositories.isError}
        days={hydrated ? (days.data ?? null) : null}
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
