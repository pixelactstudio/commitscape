import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useMutation, useQueryClient, useSuspenseQuery, type UseMutationResult } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ExternalLink, LogIn, Play, RotateCw } from "lucide-react";
import { PRODUCT } from "@commitscape/data";
import { Face, grouped, InlineLink, many, orderOf, OrgSkeleton, OrgView, Page, PageHead, Panel, searchOf, type OrgOrder } from "@commitscape/ui";
import { Nothing } from "@commitscape/ui/motion";
import { Section } from "#/components/Boundary";
import { readAllOrg } from "#/functions/org";
import { signIn } from "#/lib/auth-client";
import { orgQuery } from "#/lib/queries";

type Search = { show?: string; sort?: string; dir?: string };

const here = () => (typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`);

export const Route = createFileRoute("/org/$owner")({
  validateSearch: (s: Record<string, unknown>): Search => Object.fromEntries(Object.entries(searchOf(orderOf(s))).filter(([, v]) => v !== undefined)),
  loader: async ({ params, context }) => {
    await context.queryClient.ensureQueryData(orgQuery(params.owner)).catch(() => null);
  },
  head: ({ params }) => ({ meta: [{ title: `${params.owner}’s repositories · ${PRODUCT}` }, { name: "description", content: "Every repository of an organisation or account: its Status, Maintainers, Bus Factor and who works where." }] }),
  component: OrgPage,
});

function OrgPage() {
  const { owner } = Route.useParams();
  return (
    <Page className="flex flex-col gap-6 pb-section">
      <Section
        fallback={
          <>
            <PageHead eyebrow="Repositories" title={owner} media={<Face login={owner} name={owner} size={64} shape="rounded" />} description={<Skeleton height={16} width="min(30rem, 80%)" radius={1} />} />
            <OrgSkeleton />
          </>
        }
      >
        <Body owner={owner} />
      </Section>
    </Page>
  );
}

function Body({ owner }: { owner: string }) {
  const { data } = useSuspenseQuery(orgQuery(owner));
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const order = orderOf(search);
  const onOrder = (next: OrgOrder) => void navigate({ search: searchOf(next), replace: true, resetScroll: false });
  const queryClient = useQueryClient();
  const read = useMutation({ mutationFn: () => readAllOrg({ data: { owner } }) });
  const again = () => {
    read.reset();
    void queryClient.invalidateQueries({ queryKey: orgQuery(owner).queryKey });
  };
  const face = <Face login={owner} name={owner} size={64} shape={data.state === "ok" && data.kind === "organization" ? "rounded" : "circle"} />;
  if (data.state === "sign_in") {
    return (
      <>
        <PageHead eyebrow="Repositories" title={owner} media={face} />
        <Panel title="Sign in again" description={data.words}>
          <div className="flex flex-col items-start gap-4">
            <p className="m-0 type-body text-pretty">GitHub no longer accepts your sign-in, and commitscape never lists an account’s repositories with anyone else’s.</p>
            <Button label="Sign in with GitHub" variant="primary" icon={<Icon icon={LogIn} size="sm" />} onClick={() => void signIn(here())} />
          </div>
        </Panel>
      </>
    );
  }
  if (data.state === "not_found") {
    return (
      <>
        <PageHead eyebrow="Repositories" title={owner} />
        <div className="surface">
          <Nothing compact title={`GitHub has no account named ${owner}`} words="Check the name in the address: it is an organisation’s or a person’s login on GitHub." action={<Button label="Your dashboard" variant="secondary" size="sm" href="/dashboard" />} />
        </div>
      </>
    );
  }
  const eyebrow = data.kind === "organization" ? "Organisation" : data.mine ? "Your repositories" : "Person";
  return (
    <>
      <PageHead
        eyebrow={eyebrow}
        title={owner}
        media={face}
        description={data.mine ? "Every repository you own on GitHub, with what commitscape has read of each." : `Every repository GitHub lists for ${owner} that you may see, with what commitscape has read of each.`}
        actions={
          <>
            <ReadAllButton read={read} unread={data.org.rows.filter((r) => !r.built && !r.archived).length} />
            <Button label="On GitHub" variant="secondary" icon={<Icon icon={ExternalLink} size="sm" />} href={`https://github.com/${owner}`} target="_blank" rel="noopener noreferrer" />
          </>
        }
      />
      <ReadAllAnswer read={read} onAgain={again} />
      <p role="note" className="m-0 surface px-5 py-3 type-caption text-pretty">
        Private repositories show where commitscape’s GitHub App is installed.
        {data.install && (
          <>
            {" "}
            <InlineLink href={data.install} external>
              Install it on more
            </InlineLink>
            .
          </>
        )}
        {data.more && " GitHub lists more than these: these are the 1,000 pushed to most recently."}
      </p>
      <OrgView org={data.org} order={order} onOrder={onOrder} href={(r) => (r.built && r.remote ? `/gh/${r.remote}` : null)} />
    </>
  );
}

type ReadAllAnswer = Awaited<ReturnType<typeof readAllOrg>>;

function ReadAllButton({ read, unread }: { read: UseMutationResult<ReadAllAnswer, Error, void>; unread: number }) {
  return (
    <Button
      label="Read all"
      variant="primary"
      icon={<Icon icon={Play} size="sm" />}
      onClick={() => read.mutate()}
      isLoading={read.isPending}
      isDisabled={unread === 0 || read.data?.state === "ok"}
      tooltip={unread === 0 ? "Every repository here that is not archived has been read" : `Reads up to 20 of the ${grouped(unread)} not read yet`}
    />
  );
}

function ReadAllAnswer({ read, onAgain }: { read: UseMutationResult<ReadAllAnswer, Error, void>; onAgain: () => void }) {
  const answer = read.data;
  if (read.error) return <Banner status="warning" title={read.error.message || "Could not ask for the Builds."} />;
  if (!answer) return null;
  if (answer.state !== "ok") return <Banner status="warning" title={answer.state === "sign_in" ? answer.words : "GitHub has no such account."} />;
  const queued = answer.queued.length;
  const description = [
    queued > 0 ? "Each takes a minute or more. Check again to see their Reports." : null,
    answer.limited ? "The Builder or your hourly allowance is full just now, so some were left for later." : null,
    answer.connect.length > 0 ? `Connect ${answer.connect.join(", ")} in the GitHub App to read ${answer.connect.length === 1 ? "it" : "them"}.` : null,
    answer.failed.length > 0 ? `Could not queue ${answer.failed.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Banner
      role="status"
      status={queued > 0 ? "success" : "info"}
      title={queued > 0 ? `Queued ${many(queued, "Build", "Builds")}` : "No Build was queued"}
      description={description || undefined}
      endContent={
        <span className="flex flex-wrap gap-2">
          {answer.connect.length > 0 && answer.install && <Button label="Open the GitHub App" variant="secondary" size="sm" href={answer.install} target="_blank" rel="noopener noreferrer" />}
          <Button label="Check again" variant="secondary" size="sm" icon={<Icon icon={RotateCw} size="sm" />} onClick={onAgain} />
        </span>
      }
    />
  );
}
