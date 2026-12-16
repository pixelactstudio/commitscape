import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { VersusHead, grouped } from "@commitscape/ui";
import {
  Avatar,
  Button,
  Rows,
  SecHead,
  Section,
  SectionState,
  SkelRows,
} from "@commitscape/ui/sheet";
import { PersonSearch, type Suggestion } from "#/components/PersonPicker";
import { YouSpace } from "#/components/YouSpace";
import { profileQuery } from "#/lib/queries";

export const Route = createFileRoute("/vs/")({
  staticData: { frame: "you" },
  loader: ({ context }) => {
    if (context.user?.login)
      void context.queryClient.prefetchQuery(profileQuery(context.user.login));
    return { origin: context.origin ?? "" };
  },
  head: () => ({
    meta: [
      { title: `Versus · ${PRODUCT}` },
      {
        name: "description",
        content: "Put two developers side by side: a winner for each view, never one overall.",
      },
    ],
  }),
  component: Pick,
});

function Pick() {
  const navigate = useNavigate();
  const { origin } = Route.useLoaderData();
  const { user } = useRouteContext({ from: "__root__" });
  const me = user?.login ?? null;
  const { data: profile, isPending } = useQuery({ ...profileQuery(me ?? ""), enabled: !!me });
  const partners = profile?.partners ?? [];
  const suggestions: Suggestion[] = partners.slice(0, 6).map((p) => ({
    login: p.login,
    note: `reviewed each other ${grouped(p.reviewedTheirs)} and ${grouped(p.reviewedYours)} times`,
  }));
  const go = (b: string) => me && void navigate({ to: "/vs/$a/$b", params: { a: me, b } });
  const host = origin ? new URL(origin).host : "";
  return (
    <YouSpace title="Versus">
      {me && <VersusHead a={{ login: me, name: user?.name ?? me }} b={null} />}
      <Section label="Pick someone to face" last>
        <div className="flex w-full min-w-0 flex-col gap-5">
          <SecHead
            title="Pick someone to face"
            sub="Your review partners first. Any GitHub login works, and anyone who stays out of comparisons is not listed."
          />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <div className="w-full sm:w-[420px]">
              <PersonSearch
                onPick={go}
                suggestions={suggestions}
                not={me ? [me] : []}
                placeholder="A GitHub login or a name"
              />
            </div>
            {me && host && (
              <span className="t-small text-ink-3">
                or open a link like {host}/vs/{me}/someone
              </span>
            )}
          </div>
          {isPending && me ? (
            <SkelRows n={4} />
          ) : partners.length === 0 ? (
            <SectionState
              icon={Users}
              title="No review partners yet"
              text="No reviews between you and anyone yet, as far as GitHub shows. Search for anyone above."
              minHeight={200}
            />
          ) : (
            <Rows label="Your review partners">
              {partners.map((p) => (
                <div key={p.login} className="flex min-h-[52px] items-center gap-3 px-2 py-2">
                  <Avatar login={p.login} name={p.login} size={24} />
                  <span className="min-w-0 flex-1 truncate t-body-m text-ink">@{p.login}</span>
                  <span
                    className="hidden t-small text-ink-3 tabular-nums sm:inline"
                    title={`You reviewed @${p.login} ${grouped(p.reviewedTheirs)} times; they reviewed you ${grouped(p.reviewedYours)} times`}
                  >
                    reviewed each other {grouped(p.reviewedTheirs)} and {grouped(p.reviewedYours)}{" "}
                    times
                  </span>
                  <Button size="sm" href={`/vs/${me}/${p.login}`}>
                    Pick
                  </Button>
                </div>
              ))}
            </Rows>
          )}
        </div>
      </Section>
    </YouSpace>
  );
}
