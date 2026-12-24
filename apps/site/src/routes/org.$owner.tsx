import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Printer, SwitchHorizontal01 } from "@untitledui/icons";
import { MAX_COMPARED, PRODUCT } from "@commitscape/data";
import { OrgLoading, OrgView, orgOfProjects, type OrgProject } from "@commitscape/ui";
import { Button, PageFailed, useNotify } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { ShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { readAllOrg } from "#/functions/org";
import { startBuild } from "#/functions/repos";
import { signIn } from "#/lib/auth-client";
import { useHydrated } from "#/lib/hydrated";
import { isTokenLost } from "#/lib/token-lost";
import { projectsQuery, projectUseQuery } from "#/lib/queries";
import { SETTLE, within } from "#/lib/soon";
import { youSearch } from "#/lib/you-span";

const POLL = 10_000;
const READING_EVERY = 700;

const here = () =>
  typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

export const Route = createFileRoute("/org/$owner")({
  staticData: { frame: "you" },
  validateSearch: youSearch,
  loader: ({ params, context: { queryClient } }) => {
    const projects = projectsQuery(params.owner);
    const answer = queryClient.prefetchQuery(projects);
    return within(queryClient, SETTLE, [{ queryKey: projects.queryKey, answer }]);
  },
  head: ({ params }) => ({
    meta: [
      { title: `${params.owner} · ${PRODUCT}` },
      {
        name: "description",
        content:
          "Every project of an organisation or account, whether somebody looks after it, and whom to ask when nobody does.",
      },
    ],
  }),
  component: OrgPage,
});

function OrgPage() {
  const { owner } = Route.useParams();
  const notify = useNotify();
  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => notify({ text: "Question copied" }),
      () => notify({ kind: "failed", text: "Could not copy" }),
    );
  const hydrated = useHydrated();
  const { data } = useQuery(projectsQuery(owner));
  const compared =
    hydrated && data?.state === "ok"
      ? data.projects
          .filter((p) => p.readAt !== null && !p.archived)
          .sort((a, b) => (b.commits ?? 0) - (a.commits ?? 0))
          .slice(0, MAX_COMPARED)
          .map((p) => `${p.owner}/${p.name}`)
      : [];
  return (
    <YouSpace
      title={owner}
      organisation={owner}
      actions={
        <>
          {compared.length > 1 && (
            <Button
              variant="tertiary"
              icon={SwitchHorizontal01}
              href={`/compare?repos=${compared.join(",")}`}
            >
              Compare
            </Button>
          )}
          <ShareCopy ask={{ kind: "org", owner }} label="Copy link" />
          <span className="max-sm:hidden">
            <Button icon={Printer} onClick={() => window.print()}>
              Print
            </Button>
          </span>
        </>
      }
    >
      <Section
        key={owner}
        fallback={<OrgLoading />}
        error={(error, retry) => (
          <PageFailed
            words={error.message || "The organisation could not be read."}
            onRetry={retry}
          />
        )}
      >
        <Body owner={owner} onCopy={copy} />
      </Section>
    </YouSpace>
  );
}

function Stated({
  title,
  words,
  action,
}: {
  title: string;
  words: string;
  action: { label: string; onClick?: () => void; href?: string };
}) {
  return (
    <div className="flex flex-col items-start gap-4 px-6 py-10 max-sm:px-4">
      <div className="flex flex-col gap-1">
        <h2 className="type-heading-16 text-primary">{title}</h2>
        <p className="type-body-14 text-secondary">{words}</p>
      </div>
      <Button variant="primary" href={action.href} onClick={action.onClick}>
        {action.label}
      </Button>
    </div>
  );
}

function Body({ owner, onCopy }: { owner: string; onCopy: (text: string) => void }) {
  const query = projectsQuery(owner);
  const hydrated = useHydrated();
  const asked = useQuery({
    ...query,
    refetchInterval: (q) => {
      const found = q.state.data;
      if (found?.state === "reading") return READING_EVERY;
      return found?.state === "ok" && found.projects.some((p) => p.reading) ? POLL : false;
    },
  });
  const data = hydrated ? asked.data : undefined;
  const { data: use } = useQuery({ ...projectUseQuery(owner), enabled: data?.state === "ok" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [batch, setBatch] = useState<string[]>([]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: query.queryKey });
  const readAll = useMutation({
    mutationFn: () => readAllOrg({ data: { owner } }),
    onSuccess: (answer) => {
      if (answer.state !== "ok")
        return notify({
          kind: "failed",
          text:
            answer.state === "sign_in"
              ? answer.words
              : answer.state === "reading"
                ? "GitHub is still being read for this account. Try again in a moment."
                : "GitHub has no such account.",
        });
      setBatch(answer.queued.map((id) => id.toLowerCase()));
      const words = [
        answer.queued.length > 0
          ? `Reading ${answer.queued.length === 1 ? "1 project" : `${answer.queued.length} projects`}.`
          : "Nothing more was asked for.",
        answer.limited ? "Your allowance or the queue is full just now; the rest wait." : null,
        answer.left > 0 ? `${answer.left} more can be read later.` : null,
        answer.failed.length > 0 ? `Could not ask for ${answer.failed.join(", ")}.` : null,
      ];
      notify({
        kind: answer.failed.length > 0 ? "failed" : "done",
        text: words.filter(Boolean).join(" "),
      });
      refresh();
    },
    onError: (e: Error) => notify({ kind: "failed", text: e.message || "Could not ask for them." }),
  });
  const read = useMutation({
    mutationFn: (p: OrgProject) => startBuild({ data: { owner: p.owner, repo: p.name } }),
    onSuccess: refresh,
    onError: (e: Error) =>
      notify({ kind: "failed", text: e.message || "Could not ask for that one." }),
  });
  const found = useMemo(() => (data?.state === "ok" ? orgOfProjects(data) : null), [data]);
  if (asked.isError && !data)
    return isTokenLost(asked.error) ? null : (
      <PageFailed
        words={asked.error.message || "The organisation could not be read."}
        onRetry={() => void asked.refetch()}
      />
    );
  if (!data || data.state === "reading")
    return (
      <OrgLoading
        owner={owner}
        done={data?.state === "reading" ? data.done : null}
        of={data?.state === "reading" ? data.of : null}
      />
    );
  if (data.state === "sign_in")
    return (
      <Stated
        title="Sign in again"
        words={data.words}
        action={{ label: "Sign in with GitHub", onClick: () => void signIn(here()) }}
      />
    );
  if (data.state === "not_found")
    return (
      <Stated
        title={`GitHub has no account named ${owner}`}
        words="Check the name in the address: it is an organisation's or a person's login on GitHub."
        action={{ label: "Your Home", href: "/dashboard" }}
      />
    );
  return (
    <OrgView
      data={found!}
      use={use && !("state" in use) ? use : null}
      onCopy={onCopy}
      onRead={(p) => read.mutate(p)}
      onReadAll={() => readAll.mutate()}
      readingAll={readAll.isPending}
      batch={batch}
      onOpen={(p) => {
        void navigate({
          to: "/gh/$owner/$repo",
          params: { owner: p.owner, repo: p.name },
        });
      }}
      foot={
        data.more ? (
          <p>
            GitHub lists more repositories than these: these are the 1,000 pushed to most recently.
          </p>
        ) : undefined
      }
    />
  );
}
