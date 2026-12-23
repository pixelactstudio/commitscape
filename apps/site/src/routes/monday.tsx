import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { DeadEnd, MondayLetter } from "@commitscape/ui/arriving";
import { Button } from "@commitscape/ui/ds";
import { makeMondayFeed } from "#/functions/dashboard";
import { mondayQuery } from "#/lib/queries";

export const Route = createFileRoute("/monday")({
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/monday" } });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(mondayQuery()),
  head: () => ({ meta: [{ title: `Monday · ${PRODUCT}` }] }),
  component: Monday,
});

function Monday() {
  const { data } = useSuspenseQuery(mondayQuery());
  const feed = useMutation({ mutationFn: () => makeMondayFeed() });
  if (!data)
    return (
      <DeadEnd
        logo={false}
        title="Your Monday could not be made"
        words="GitHub did not say who you are. Sign in again, then come back."
        actions={
          <Button variant="primary" size="lg" href="/me">
            Settings
          </Button>
        }
      />
    );
  return (
    <MondayLetter
      monday={data}
      feed={{
        address: feed.data ?? null,
        making: feed.isPending,
        failed: feed.error ? feed.error.message : null,
        onMake: () => feed.mutate(),
      }}
    />
  );
}
