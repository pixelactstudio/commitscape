import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRight, Lock, Play, SearchX } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { grouped } from "@commitscape/ui";
import {
  Button,
  Cell,
  Count,
  FilterField,
  GitHubMark,
  Language,
  Rows,
  SecHead,
  Section,
  SectionState,
  Segmented,
  Skel,
  SkelRows,
  Th,
  Tr,
} from "@commitscape/ui/sheet";
import { PinToggle } from "@commitscape/ui/shell";
import { YouSpace } from "#/components/YouSpace";
import { startBuild } from "#/functions/repos";
import { PIN_LIMIT, usePin } from "#/lib/pins";
import { dashboardQuery } from "#/lib/queries";
import { groupRepositories, pushAgo, reportWords, type RepoRow } from "#/lib/repositories";

export const Route = createFileRoute("/repositories")({
  staticData: { frame: "you" },
  beforeLoad: ({ context }) => {
    if (!context.user) throw redirect({ to: "/sign-in", search: { next: "/repositories" } });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery()),
  head: () => ({ meta: [{ title: `Repositories · ${PRODUCT}` }] }),
  pendingComponent: () => (
    <Frame>
      <Loading />
    </Frame>
  ),
  errorComponent: ({ reset }) => (
    <Frame>
      <Section last>
        <SectionState
          kind="error"
          title="Your repositories could not be read"
          text="GitHub did not answer the Site just now. Nothing changed on your side."
          action={{ label: "Try again", onClick: reset }}
          minHeight={360}
        />
      </Section>
    </Frame>
  ),
  component: Repositories,
});

function Frame({ children, install }: { children: React.ReactNode; install?: string | null }) {
  return (
    <YouSpace
      title="Repositories"
      actions={
        install ? (
          <Button variant="primary" icon={GitHubMark} href={install} external>
            Add repositories
          </Button>
        ) : undefined
      }
    >
      {children}
    </YouSpace>
  );
}

function Loading() {
  return (
    <Section last className="lg:flex-col! lg:gap-5!">
      <div className="flex flex-col gap-2">
        <Skel w={260} h={16} />
        <Skel w={420} h={12} />
      </div>
      <SkelRows n={8} avatar={false} />
    </Section>
  );
}

function Repositories() {
  const { data } = useSuspenseQuery(dashboardQuery());
  const [account, setAccount] = useState("all");
  const [query, setQuery] = useState("");
  const pin = usePin();
  const client = useQueryClient();
  const build = useMutation({
    mutationFn: (r: RepoRow) => startBuild({ data: { owner: r.owner, repo: r.name } }),
    onSettled: () => client.invalidateQueries({ queryKey: dashboardQuery().queryKey }),
  });
  const groups = groupRepositories(data.repositories, data.accounts, data.login, account, query);
  const total = data.repositories.length;
  const shown = groups.reduce((s, g) => s + g.repos.length, 0);
  const full = data.repositories.filter((r) => r.pinned).length >= PIN_LIMIT;
  if (data.reason === "token_lost")
    return (
      <Frame install={data.install}>
        <Section last>
          <SectionState
            icon={Lock}
            title="Needs sign-in"
            text="GitHub no longer accepts your sign-in, so the repositories the App can read cannot be listed."
            minHeight={360}
          />
        </Section>
      </Frame>
    );
  if (data.reason === "github")
    return (
      <Frame install={data.install}>
        <Section last>
          <SectionState
            kind="error"
            title="Your repositories could not be read"
            text="GitHub did not answer the Site just now. Nothing changed on your side."
            action={{
              label: "Try again",
              onClick: () => void client.invalidateQueries({ queryKey: dashboardQuery().queryKey }),
            }}
            minHeight={360}
          />
        </Section>
      </Frame>
    );
  if (total === 0)
    return (
      <Frame install={data.install}>
        <Section last>
          <SectionState
            icon={GitHubMark}
            title="The GitHub App is not installed yet"
            text="Install it on your account or an organisation and choose the repositories it may read. They show here, ready to pin."
            action={
              data.install ? { label: "Install the GitHub App", href: data.install } : undefined
            }
            minHeight={360}
          />
        </Section>
      </Frame>
    );
  return (
    <Frame install={data.install}>
      <Section last className="lg:flex-col! lg:gap-5!">
        <SecHead
          title={
            <span className="inline-flex items-center gap-2">
              Your repositories <Count n={total} />
            </span>
          }
          sub={`From the ${data.accounts.length} ${data.accounts.length === 1 ? "account" : "accounts"} you installed the GitHub App on, and those you opened or committed to. Pin up to six to keep them in the panel.`}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label="Account"
            value={account}
            onChange={setAccount}
            options={[
              { value: "all", label: "All", count: total },
              ...data.accounts.map((a) => ({
                value: a.account.toLowerCase(),
                label: a.account,
                count: data.repositories.filter(
                  (r) => r.account === a.account && r.sources.includes("installed"),
                ).length,
              })),
            ]}
          />
          <FilterField
            label="Find a repository"
            value={query}
            onChange={setQuery}
            placeholder="Find by name or description"
          />
        </div>
        {shown === 0 ? (
          <SectionState
            icon={SearchX}
            title="No repository matches"
            text={`Nothing in ${account === "all" ? "your accounts" : account} is called or described as “${query}”.`}
            action={{
              label: "Clear the search",
              onClick: () => {
                setQuery("");
                setAccount("all");
              },
            }}
            minHeight={280}
          />
        ) : (
          <div className="flex w-full flex-col overflow-x-auto">
            <div className="min-w-[860px]">
              <Th>
                <Cell grow>Repository</Cell>
                <Cell w={240}>Report</Cell>
                <Cell w={140}>Language</Cell>
                <Cell w={64} num>
                  Stars
                </Cell>
                <Cell w={80} num>
                  Last push
                </Cell>
                <Cell w={40} className="justify-end">
                  Pin
                </Cell>
              </Th>
              {groups.map((g) => (
                <div key={g.title} className="flex flex-col">
                  <div className="mt-2 flex h-9 items-center gap-2 rounded-md bg-sunken px-2">
                    <span className="t-small-m text-ink">{g.title}</span>
                    <Count n={g.repos.length} />
                    <span className="flex-1" />
                    {g.manage && (
                      <a
                        href={g.manage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink"
                      >
                        Manage on GitHub <ArrowRight size={14} aria-hidden />
                      </a>
                    )}
                  </div>
                  <Rows label={g.title}>
                    {g.repos.map((r) => {
                      const words = reportWords(r);
                      const pinned = r.pinned;
                      return (
                        <Tr key={r.id} className="min-h-[53px]">
                          <Cell grow className="flex-col items-start gap-0">
                            <a
                              href={`/gh/${r.owner}/${r.name}`}
                              className="inline-flex items-center gap-1.5 t-body-m text-ink no-underline hover:underline"
                            >
                              {g.manage === null ? `${r.owner}/${r.name}` : r.name}
                              {r.private && (
                                <Lock size={12} aria-label="Private" className="text-ink-3" />
                              )}
                            </a>
                            {r.description && (
                              <span className="line-clamp-1 t-small text-ink-3">
                                {r.description}
                              </span>
                            )}
                          </Cell>
                          <Cell w={240} className="gap-2">
                            <span
                              className={`inline-flex h-5 items-center rounded-[5px] px-1.5 t-small-m whitespace-nowrap ${
                                r.report === "built"
                                  ? "bg-presence-active-bg text-presence-active-ink"
                                  : r.report === "building"
                                    ? "bg-brand-100 text-brand-700"
                                    : r.report === "queued"
                                      ? "bg-hover text-ink-2"
                                      : "border border-rule text-ink-2"
                              }`}
                            >
                              {words.badge}
                            </span>
                            {words.note && (
                              <span
                                className={`truncate t-small ${words.stale ? "text-presence-quiet-ink" : "text-ink-3"}`}
                              >
                                {words.note}
                              </span>
                            )}
                            {r.report === "none" && (
                              <Button
                                size="sm"
                                icon={Play}
                                onClick={() => build.mutate(r)}
                                disabled={build.isPending && build.variables?.id === r.id}
                              >
                                Build
                              </Button>
                            )}
                          </Cell>
                          <Cell w={140}>{r.language ? <Language name={r.language} /> : null}</Cell>
                          <Cell w={64} num className="t-body text-ink-2">
                            {r.stars === null ? "" : grouped(r.stars)}
                          </Cell>
                          <Cell w={80} num className="t-body text-ink-3">
                            {r.pushedAt === null ? "" : pushAgo(r.pushedAt)}
                          </Cell>
                          <Cell w={40} className="justify-end">
                            <PinToggle
                              pinned={pinned}
                              label={`${r.owner}/${r.name}`}
                              disabled={!pinned && full}
                              busy={
                                pin.isPending &&
                                `${pin.variables?.owner}/${pin.variables?.name}`.toLowerCase() ===
                                  r.id
                              }
                              onToggle={() =>
                                pin.mutate({ owner: r.owner, name: r.name, pinned: !pinned })
                              }
                            />
                          </Cell>
                        </Tr>
                      );
                    })}
                  </Rows>
                </div>
              ))}
            </div>
          </div>
        )}
      </Section>
    </Frame>
  );
}
