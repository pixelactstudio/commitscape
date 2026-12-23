import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Building2, Columns3, LogIn, Play } from "lucide-react";
import { MAX_COMPARED, PRODUCT, type OrgRow } from "@commitscape/data";
import { orderOf, OrgSkeleton, OrgView, searchOf, type OrgOrder } from "@commitscape/ui";
import { Button, Col, Section as SheetSection, SecHead, SectionState } from "@commitscape/ui/sheet";
import { Section } from "#/components/Boundary";
import { ShareCopy } from "#/components/ShareCopy";
import { YouSpace } from "#/components/YouSpace";
import { YouWindow } from "#/components/YouWindow";
import { useYouSpan, youSearch, type YouSpan } from "#/lib/you-span";
import { readAllOrg } from "#/functions/org";
import { startBuild } from "#/functions/repos";
import { signIn } from "#/lib/auth-client";
import { orgQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

type Search = { show?: string; sort?: string; dir?: string; w?: YouSpan };

const here = () =>
  typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

export const Route = createFileRoute("/org/$owner")({
  staticData: { frame: "you" },
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...Object.fromEntries(Object.entries(searchOf(orderOf(s))).filter(([, v]) => v !== undefined)),
    ...youSearch(s),
  }),
  loader: async ({ params, context }) => {
    await context.queryClient.ensureQueryData(orgQuery(params.owner)).catch(() => null);
  },
  head: ({ params }) => ({
    meta: [
      { title: `${params.owner} · ${PRODUCT}` },
      {
        name: "description",
        content:
          "Every repository of an organisation or account: its Status, Maintainers, Bus Factor, who keeps it going and what is worth a look.",
      },
    ],
  }),
  component: OrgPage,
});

function OrgPage() {
  const { owner } = Route.useParams();
  return (
    <Section
      fallback={
        <YouSpace title={owner} organisation={owner} window={<YouWindow />}>
          <OrgSkeleton />
        </YouSpace>
      }
    >
      <Body owner={owner} />
    </Section>
  );
}

function Body({ owner }: { owner: string }) {
  const { data } = useSuspenseQuery(orgQuery(owner));
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const span = useYouSpan();
  const navigate = useNavigate({ from: Route.fullPath });
  const queryClient = useQueryClient();
  const toast = useToast();
  const order = orderOf(search);
  const onOrder = (next: OrgOrder) =>
    void navigate({
      search: (s) => ({ ...searchOf(next), w: s.w }),
      replace: true,
      resetScroll: false,
    });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orgQuery(owner).queryKey });
  const readAll = useMutation({
    mutationFn: () => readAllOrg({ data: { owner } }),
    onSuccess: (answer) => {
      if (answer.state !== "ok")
        return toast(
          answer.state === "sign_in" ? answer.words : "GitHub has no such account.",
          "error",
        );
      const words = [
        answer.queued.length > 0
          ? `Queued ${answer.queued.length === 1 ? "1 Build" : `${answer.queued.length} Builds`}.`
          : "No Build was queued.",
        answer.limited ? "The Builder or your allowance is full just now; the rest wait." : null,
        answer.connect.length > 0
          ? `Connect ${answer.connect.join(", ")} in the GitHub App to build ${answer.connect.length === 1 ? "it" : "them"}.`
          : null,
        answer.failed.length > 0 ? `Could not queue ${answer.failed.join(", ")}.` : null,
      ];
      toast(words.filter(Boolean).join(" "), answer.failed.length > 0 ? "error" : "info");
      refresh();
    },
    onError: (e: Error) => toast(e.message || "Could not ask for the Builds.", "error"),
  });
  const build = useMutation({
    mutationFn: (row: OrgRow) => {
      const [o = owner, n = row.name] = (row.remote ?? "").split("/");
      return startBuild({ data: { owner: o, repo: n } });
    },
    onSuccess: refresh,
    onError: (e: Error) => toast(e.message || "Could not queue that Build.", "error"),
  });
  if (data.state === "sign_in" || data.state === "not_found") {
    return (
      <YouSpace title={owner} organisation={owner}>
        <SheetSection last>
          <Col>
            <SecHead title="Repositories" />
            {data.state === "sign_in" ? (
              <SectionState
                icon={LogIn}
                title="Sign in again"
                text={data.words}
                action={{ label: "Sign in with GitHub", onClick: () => void signIn(here()) }}
              />
            ) : (
              <SectionState
                icon={Building2}
                title={`GitHub has no account named ${owner}`}
                text="Check the name in the address: it is an organisation's or a person's login on GitHub."
                action={{ label: "Your Home", href: "/dashboard" }}
              />
            )}
          </Col>
        </SheetSection>
      </YouSpace>
    );
  }
  const rows = data.org.rows;
  const built = rows.filter((r) => r.vitals && r.remote);
  const unread = rows.filter((r) => !r.built && !r.archived);
  const queued = new Set(data.building.map((b) => b.toLowerCase()));
  const waiting = unread.filter((r) => !queued.has((r.remote ?? "").toLowerCase()));
  const top = [...built]
    .sort((a, b) => (b.vitals?.trend.commits ?? 0) - (a.vitals?.trend.commits ?? 0))
    .slice(0, MAX_COMPARED);
  const compare = top.length >= 2 ? `/compare?repos=${top.map((r) => r.remote).join(",")}` : null;
  const actions =
    built.length < 2 && waiting.length > 0 ? (
      <Button
        variant="primary"
        icon={Play}
        onClick={() => readAll.mutate()}
        disabled={readAll.isPending}
      >
        Build all
      </Button>
    ) : (
      <Button icon={Columns3} href={compare ?? undefined} disabled={!compare}>
        Compare repositories
      </Button>
    );
  return (
    <YouSpace
      title={owner}
      organisation={owner}
      window={<YouWindow />}
      actions={
        <>
          {actions}
          <ShareCopy ask={{ kind: "org", owner }} label="Share" />
        </>
      }
    >
      <OrgView
        org={data.org}
        span={span}
        order={order}
        onOrder={onOrder}
        href={(r) => (r.built && r.vitals && r.remote ? `/gh/${r.remote}` : null)}
        onBuild={(r) => build.mutate(r)}
        onBuildAll={() => readAll.mutate()}
        buildingAll={readAll.isPending}
        languages={data.languages}
        building={data.building}
        worth={data.worth}
        viewer={user?.login ?? null}
      />
      {(data.more || data.install) && (
        <p className="m-0 px-4 pb-8 t-small text-ink-3 sm:px-sheet-pad">
          {data.more
            ? "GitHub lists more repositories than these: these are the 1,000 pushed to most recently. "
            : ""}
          Private repositories show where commitscape's GitHub App is installed.
          {data.install && (
            <>
              {" "}
              <a
                href={data.install}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink-2 underline"
              >
                Install it on more
              </a>
              .
            </>
          )}
        </p>
      )}
    </YouSpace>
  );
}
