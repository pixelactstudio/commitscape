import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouteContext } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { Facing, grouped } from "@commitscape/ui";
import { Avatar, Badge, Rows, SecHead, Section, Skel, Tr } from "@commitscape/ui/sheet";
import { PersonSearch, type Suggestion } from "#/components/PersonPicker";
import { YouSpace } from "#/components/YouSpace";
import { profileQuery } from "#/lib/queries";

export const Route = createFileRoute("/vs/")({
  staticData: { frame: "you" },
  loader: ({ context }) => {
    if (context.user?.login)
      void context.queryClient.prefetchQuery(profileQuery(context.user.login));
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

const MATCHES: [string, string, string][] = [
  ["gaearon", "acdlite", "Two people behind React"],
  ["torvalds", "gregkh", "The Linux kernel and its stable branches"],
  ["sindresorhus", "tj", "Two prolific authors of npm packages"],
  ["yyx990803", "Rich-Harris", "Vue and Svelte"],
  ["BurntSushi", "dtolnay", "Rust crates in everyone’s lockfile"],
  ["mitchellh", "kelseyhightower", "Infrastructure tools"],
];

function Pick() {
  const navigate = useNavigate();
  const { user } = useRouteContext({ from: "__root__" });
  const me = user?.login ?? null;
  const { data: profile, isPending } = useQuery({ ...profileQuery(me ?? ""), enabled: !!me });
  const partners = (profile?.partners ?? []).slice(0, 6);
  const suggestions: Suggestion[] = partners.map((p) => ({
    login: p.login,
    note: `${grouped(p.reviewedTheirs + p.reviewedYours)} reviews between you`,
  }));
  const go = (b: string) => me && void navigate({ to: "/vs/$a/$b", params: { a: me, b } });
  return (
    <YouSpace title="Versus">
      <Section label="Pick someone">
        <div className="flex w-full flex-col gap-6 lg:flex-row lg:items-start lg:justify-between lg:gap-10">
          <div className="flex flex-col gap-4">
            {me && <Facing login={me} name={user?.name ?? me} side="a" />}
            <div className="flex max-w-[460px] flex-col gap-1">
              <h2 className="m-0 t-display text-ink">You versus someone</h2>
              <p className="m-0 t-body text-ink-2 text-pretty">
                Pull requests, reviews, lines that still run, streaks and more, side by side. A
                winner for each view, never one overall.
              </p>
            </div>
          </div>
          <div className="w-full lg:w-[400px]">
            <PersonSearch
              onPick={go}
              suggestions={suggestions}
              not={me ? [me] : []}
              placeholder="Someone to put next to you"
            />
          </div>
        </div>
      </Section>
      <Section label="People you review with" className="lg:flex-row">
        <div className="flex w-full min-w-0 flex-col gap-4">
          <SecHead
            title="People you review with"
            sub="Whose pull requests you reviewed, and who reviewed yours, most first."
          />
          {isPending && me ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((i) => (
                <Skel key={i} h={20} w={`${40 + i * 10}%`} />
              ))}
            </div>
          ) : partners.length === 0 ? (
            <p className="m-0 t-body text-ink-3">
              No reviews between you and anyone yet, as far as GitHub shows. Search for someone
              above.
            </p>
          ) : (
            <Rows label="People you review with">
              {partners.map((p) => (
                <Tr key={p.login} href={`/vs/${me}/${p.login}`}>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Avatar login={p.login} name={p.login} size={20} />
                    <span className="truncate t-body-m text-ink">@{p.login}</span>
                  </span>
                  <span className="t-small text-ink-3 tabular-nums">
                    you reviewed {grouped(p.reviewedTheirs)}, they reviewed{" "}
                    {grouped(p.reviewedYours)}
                  </span>
                  <ArrowRight size={14} aria-hidden className="text-ink-3" />
                </Tr>
              ))}
            </Rows>
          )}
        </div>
      </Section>
      <Section label="Or two others" last>
        <div className="flex w-full min-w-0 flex-col gap-4">
          <SecHead title="Or two others" sub="People whose work many repositories depend on." />
          <Rows label="Two others">
            {MATCHES.map(([x, y, why]) => (
              <Tr key={`${x}${y}`} href={`/vs/${x}/${y}`}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Avatar login={x} name={x} size={20} />
                  <span className="truncate t-body-m text-ink">@{x}</span>
                  <Badge outline>versus</Badge>
                  <Avatar login={y} name={y} size={20} />
                  <span className="truncate t-body-m text-ink">@{y}</span>
                </span>
                <span className="hidden truncate t-small text-ink-3 sm:inline">{why}</span>
                <ArrowRight size={14} aria-hidden className="text-ink-3" />
              </Tr>
            ))}
          </Rows>
        </div>
      </Section>
    </YouSpace>
  );
}
