import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { Waiting } from "@commitscape/ui/person";
import { Avatar, Button } from "@commitscape/ui/ds";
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
  const { user } = Route.useRouteContext();
  const me = user?.login ?? null;
  const { data: profile, isError } = useQuery({ ...profileQuery(me ?? ""), enabled: !!me });
  const partners = profile?.partners ?? [];
  const count = (n: number) => n.toLocaleString("en-US");
  const suggestions: Suggestion[] = partners.slice(0, 6).map((p) => ({
    login: p.login,
    note: `reviewed each other ${count(p.reviewedTheirs)} and ${count(p.reviewedYours)} times`,
  }));
  const go = (b: string) => me && void navigate({ to: "/vs/$a/$b", params: { a: me, b } });
  const host = origin ? new URL(origin).host : "";
  return (
    <YouSpace title="Versus">
      <div className="flex w-full max-w-140 flex-col gap-6 px-6 py-10 max-sm:px-4 max-sm:py-4">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">Pick someone to face</h2>
          <p className="type-body-14 text-pretty text-secondary">
            Your review partners first. Any GitHub login works, and anyone who stays out of
            comparisons is not listed.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <PersonSearch
            onPick={go}
            suggestions={suggestions}
            not={me ? [me] : []}
            placeholder="A GitHub login or a name"
          />
          {me && host && (
            <span className="type-small-13 text-tertiary">
              Or open a link like {host}/vs/{me}/someone
            </span>
          )}
        </div>
        {me && !profile && !isError ? (
          <Waiting height={208} label="Reading your review partners" />
        ) : partners.length === 0 ? (
          <p className="type-body-14 text-secondary">
            No reviews between you and anyone yet, as far as GitHub shows. Search for anyone above.
          </p>
        ) : (
          <ul aria-label="Your review partners" className="m-0 flex list-none flex-col p-0">
            {partners.map((p) => (
              <li
                key={p.login}
                className="flex min-h-13 items-center gap-3 border-t border-line-subtle py-2"
              >
                <Avatar login={p.login} name={p.login} size={24} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate type-body-14-medium text-primary">@{p.login}</span>
                  <span
                    className="type-small-13 text-tertiary tabular-nums"
                    title={`You reviewed @${p.login} ${count(p.reviewedTheirs)} times; they reviewed you ${count(p.reviewedYours)} times`}
                  >
                    reviewed each other {count(p.reviewedTheirs)} and {count(p.reviewedYours)} times
                  </span>
                </span>
                <Button href={`/vs/${me}/${p.login}`} className="max-sm:h-11">
                  Pick
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </YouSpace>
  );
}
