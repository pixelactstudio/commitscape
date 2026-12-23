import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { Download, FileText, Link2 } from "lucide-react";
import { NO_COPY, PRODUCT } from "@commitscape/data";
import { Button, Section, SectionState } from "@commitscape/ui/sheet";
import { YouSpace } from "#/components/YouSpace";
import { WorkDoc } from "#/components/you/WorkDoc";
import { sharedWorkQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

export const Route = createFileRoute("/u/$login_/work_/$id")({
  staticData: { frame: "you" },
  loader: async ({ params, context }) => {
    try {
      const work = await context.queryClient.fetchQuery(sharedWorkQuery(params.id));
      if (work.login.toLowerCase() !== params.login.toLowerCase())
        throw redirect({
          to: "/u/$login/work/$id",
          params: { login: work.login, id: params.id },
          replace: true,
        });
      return { work, origin: context.origin ?? "" };
    } catch (e) {
      if (e instanceof Error && e.message === NO_COPY) throw notFound();
      throw e;
    }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `${loaderData.work.name ?? loaderData.work.login}’s Proof of Work, ${loaderData.work.from} to ${loaderData.work.to} · ${PRODUCT}`
          : `Not found · ${PRODUCT}`,
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  notFoundComponent: Gone,
  component: SharedProof,
});

function Gone() {
  return (
    <YouSpace title="Proof of Work">
      <Section last>
        <SectionState
          title="This link opens nothing"
          text="It was deleted, or what it showed is no longer public."
          minHeight={360}
        />
      </Section>
    </YouSpace>
  );
}

const LONG = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function SharedProof() {
  const { id } = Route.useParams();
  const { origin } = Route.useLoaderData();
  const { data: work } = useSuspenseQuery(sharedWorkQuery(id));
  const toast = useToast();
  const name = work.name ?? work.login;
  return (
    <YouSpace
      title="Proof of Work"
      actions={
        <>
          <Button icon={Download} href={`/api/work/s/${id}/proof.md`}>
            Markdown
          </Button>
          <Button icon={FileText} href={`/api/work/s/${id}/proof.pdf`}>
            PDF
          </Button>
          <Button
            variant="primary"
            icon={Link2}
            onClick={() =>
              void navigator.clipboard
                ?.writeText(`${origin}/u/${work.login}/work/${id}`)
                .then(() => toast("Link copied"))
            }
          >
            Copy link
          </Button>
        </>
      }
    >
      <Section last>
        <div className="flex min-w-0 flex-1 flex-col lg:max-w-[720px]">
          <WorkDoc
            work={work}
            name={name}
            eyebrow={`Proof of Work, kept on ${LONG.format(new Date(work.at * 1000))}`}
          />
        </div>
      </Section>
    </YouSpace>
  );
}
