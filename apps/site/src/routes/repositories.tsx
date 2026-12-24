import { useState } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { PRODUCT, type MyRepository } from "@commitscape/data";
import { reasonOf } from "@commitscape/ui/arriving";
import { Button, Notice, PageFailed, useNotify } from "@commitscape/ui/ds";
import {
  RepositoriesActions,
  RepositoriesSkeleton,
  RepositoriesView,
  sortOf,
  type RepoSort,
} from "@commitscape/ui/places";
import { AddRepository } from "#/components/AddRepository";
import { YouSpace } from "#/components/YouSpace";
import { chooseMyRepositories } from "#/functions/dashboard";
import { startBuild } from "#/functions/repos";
import { useHydrated } from "#/lib/hydrated";
import { usePin } from "#/lib/pins";
import { dashboardQuery, myRepositoriesQuery, needsQuery } from "#/lib/queries";

const SETTLE = 400;

type Asked = { sort?: RepoSort; whose?: string; q?: string; add?: boolean };

export const Route = createFileRoute("/repositories")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Asked => ({
    ...(sortOf(s.sort) !== "visit" ? { sort: sortOf(s.sort) } : {}),
    ...(typeof s.whose === "string" && s.whose !== "" && s.whose !== "all"
      ? { whose: s.whose }
      : {}),
    ...(typeof s.q === "string" && s.q !== "" ? { q: s.q } : {}),
    ...(s.add === true || s.add === "true" ? { add: true } : {}),
  }),
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/repositories" } });
  },
  loader: async ({ context }) => {
    const client = context.queryClient;
    void client.prefetchQuery(dashboardQuery());
    const asked = client.prefetchQuery(needsQuery());
    await client.ensureQueryData(myRepositoriesQuery());
    await Promise.race([asked, new Promise<void>((go) => setTimeout(go, SETTLE))]);
    return {
      now: Math.floor(Date.now() / 1000),
      needsDrawn: client.getQueryData(needsQuery().queryKey) !== undefined,
    };
  },
  head: () => ({ meta: [{ title: `Repositories · ${PRODUCT}` }] }),
  pendingComponent: () => (
    <YouSpace title="Repositories">
      <RepositoriesSkeleton />
    </YouSpace>
  ),
  errorComponent: ({ reset }) => (
    <YouSpace title="Repositories">
      <PageFailed
        words="Your repositories could not be read. Nothing changed on your side."
        onRetry={reset}
      />
    </YouSpace>
  ),
  component: Repositories,
});

function Repositories() {
  const { now, needsDrawn } = Route.useLoaderData();
  const hydrated = useHydrated();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const client = useQueryClient();
  const notify = useNotify();
  const { data } = useSuspenseQuery(myRepositoriesQuery());
  const asked = useQuery(needsQuery()).data?.items ?? null;
  const needs = hydrated || needsDrawn ? asked : null;
  const dashboard = useQuery(dashboardQuery()).data;
  const pin = usePin();
  const [query, setQuery] = useState(search.q ?? "");
  const go = (next: Partial<Asked>) =>
    void navigate({
      search: (at) => ({ ...at, ...next }),
      replace: true,
      resetScroll: false,
    });
  const list = myRepositoriesQuery().queryKey;
  const leave = useMutation({
    mutationFn: (v: { repo: MyRepository; left: boolean }) =>
      chooseMyRepositories({ data: { repositories: [{ id: v.repo.id, left: v.left }] } }),
    onMutate: async (v) => {
      await client.cancelQueries({ queryKey: list });
      const before = client.getQueryData(list);
      client.setQueryData(
        list,
        (d) =>
          d && {
            ...d,
            repositories: d.repositories.map((r) =>
              r.id === v.repo.id ? { ...r, left: v.left } : r,
            ),
          },
      );
      return { before };
    },
    onSuccess: (_, v) =>
      notify(
        v.left
          ? {
              text: "Left out of this list",
              action: { label: "Bring back", onClick: () => leave.mutate({ ...v, left: false }) },
            }
          : { text: `${v.repo.name} is back` },
      ),
    onError: (e, v, context) => {
      if (context?.before) client.setQueryData(list, context.before);
      notify({
        kind: "failed",
        text: reasonOf(e),
        action: { label: "Try again", onClick: () => leave.mutate(v) },
      });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: list });
      void client.invalidateQueries({ queryKey: needsQuery().queryKey });
    },
  });
  const read = useMutation({
    mutationFn: (repo: MyRepository) =>
      startBuild({ data: { owner: repo.owner, repo: repo.name } }),
    onSuccess: (_, repo) => {
      notify({
        kind: "working",
        text: `Reading ${repo.owner}/${repo.name}`,
        action: { label: "Hide", onClick: () => {} },
      });
      void client.invalidateQueries({ queryKey: list });
    },
    onError: (e) => notify({ kind: "failed", text: reasonOf(e) }),
  });
  const copy = (repo: MyRepository) =>
    void navigator.clipboard
      .writeText(`${window.location.origin}/gh/${repo.owner}/${repo.name}`)
      .then(() => notify({ text: "Link copied" }))
      .catch(() => notify({ kind: "failed", text: "Could not copy here." }));
  const install = dashboard?.install ?? null;
  const login = dashboard?.login ?? null;
  const sort = search.sort ?? "visit";
  return (
    <YouSpace
      title="Repositories"
      phoneActions={false}
      actions={
        <RepositoriesActions
          sort={sort}
          onSort={(next) => go({ sort: next === "visit" ? undefined : next })}
          onAdd={() => go({ add: true })}
        />
      }
    >
      {dashboard?.reason === "github" && (
        <Notice
          kind="old"
          action={{
            label: "Try again",
            onClick: () => void client.invalidateQueries({ queryKey: dashboardQuery().queryKey }),
          }}
        >
          GitHub does not answer. This is the list as it was last read.
        </Notice>
      )}
      {data.repositories.length === 0 ? (
        <div className="flex flex-col items-start gap-4 px-6 py-10 max-sm:px-4">
          <div className="flex flex-col gap-1">
            <h2 className="type-title-28 text-primary">No repository here yet</h2>
            <p className="type-body-14 text-secondary">
              Add any public one by its address, or let the GitHub App read your private ones.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => go({ add: true })}>
              Add a repository
            </Button>
            {install && <Button href={install}>Install the GitHub App</Button>}
          </div>
        </div>
      ) : (
        <RepositoriesView
          repositories={data.repositories}
          needs={needs}
          login={login}
          now={now}
          sort={sort}
          whose={search.whose ?? "all"}
          query={query}
          onWhose={(whose) => go({ whose: whose === "all" ? undefined : whose })}
          onQuery={(q) => {
            setQuery(q);
            go({ q: q || undefined });
          }}
          onAdd={() => go({ add: true })}
          onPin={(repo) => pin.mutate({ owner: repo.owner, name: repo.name, pinned: !repo.pinned })}
          onRead={(repo) => read.mutate(repo)}
          onLeave={(repo, left) => leave.mutate({ repo, left })}
          onCopy={copy}
        />
      )}
      {search.add && <AddRepository install={install} onClose={() => go({ add: undefined })} />}
    </YouSpace>
  );
}
