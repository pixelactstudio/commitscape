import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { ChooseHome, type Choosable } from "@commitscape/ui/arriving";
import { chooseMyRepositories } from "#/functions/dashboard";
import { dashboardQuery, latelyQuery, myRepositoriesQuery, needsQuery } from "#/lib/queries";
import { returnTo } from "#/lib/access";

export const Route = createFileRoute("/welcome")({
  staticData: { frame: "bare" },
  validateSearch: (s: Record<string, unknown>): { next?: string } =>
    typeof s.next === "string" && s.next.length <= 2000 ? { next: s.next } : {},
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(myRepositoriesQuery()),
      context.queryClient.ensureQueryData(dashboardQuery()),
    ]);
  },
  head: () => ({
    meta: [
      { title: `What should Home follow? · ${PRODUCT}` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Welcome,
});

function Welcome() {
  const { next } = Route.useSearch();
  const { user } = Route.useRouteContext();
  const { data: mine } = useSuspenseQuery(myRepositoriesQuery());
  const { data: dashboard } = useSuspenseQuery(dashboardQuery());
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const leave = () => void navigate({ href: returnTo(next) });
  const repositories: Choosable[] = mine.repositories
    .filter((r) => !r.left)
    .map((r) => ({
      id: r.id,
      owner: r.owner,
      name: r.name,
      account: r.account,
      installed: r.sources.includes("installed"),
      state: r.state,
      progress: r.progress,
      days: r.days,
      yours: r.yours,
      commits: r.commits,
      yourCommits: r.yourCommits,
      followed: r.followed,
    }));
  const save = useMutation({
    mutationFn: (chosen: Set<string>) =>
      chooseMyRepositories({
        data: {
          repositories: repositories
            .filter((r) => r.state !== "gone")
            .slice(0, 500)
            .map((r) => ({ id: r.id, followed: chosen.has(r.id) })),
        },
      }),
    onSuccess: async () => {
      await Promise.all(
        [myRepositoriesQuery(), needsQuery(), latelyQuery()].map((q) =>
          queryClient.invalidateQueries({ queryKey: q.queryKey }),
        ),
      );
      leave();
    },
  });
  return (
    <ChooseHome
      name={user?.name ?? user?.login ?? "You"}
      login={user?.login ?? null}
      repositories={repositories}
      install={dashboard?.install}
      saving={save.isPending}
      error={save.error?.message}
      onFollow={(chosen) => save.mutate(chosen)}
      onLater={leave}
    />
  );
}
