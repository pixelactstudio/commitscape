import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { cappedWords, PRODUCT } from "@commitscape/data";
import { SharedProofPage } from "@commitscape/ui/person";
import { Button } from "@commitscape/ui/ds";
import { sharedWorkMoreQuery, sharedWorkQuery } from "#/lib/queries";

export const Route = createFileRoute("/u/$login_/work_/$id")({
  staticData: { frame: "bare" },
  loader: async ({ params, context }) => {
    try {
      const work = await context.queryClient.ensureQueryData(sharedWorkQuery(params.id));
      void context.queryClient.prefetchQuery(sharedWorkMoreQuery(params.id));
      return { work };
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("There is no shared Proof of Work"))
        throw notFound();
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
  const { login } = Route.useParams();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface-canvas px-4 text-center">
      <div className="flex max-w-105 flex-col gap-1">
        <h1 className="type-title-28 text-balance text-primary">This link opens nothing</h1>
        <p className="type-body-14 text-pretty text-secondary">
          Its Proof of Work was deleted by the person who shared it, or never made.
        </p>
      </div>
      <Button href={`/u/${login}`}>{`@${login}’s Profile`}</Button>
    </div>
  );
}

function SharedProof() {
  const { id } = Route.useParams();
  const { data: work } = useSuspenseQuery(sharedWorkQuery(id));
  const { data: more } = useSuspenseQuery(sharedWorkMoreQuery(id));
  return (
    <SharedProofPage
      login={work.login}
      name={work.name ?? work.login}
      from={work.from}
      to={work.to}
      at={work.at}
      items={work.items}
      more={more}
      reviews={work.noReviews !== true}
      capped={cappedWords(work.capped)}
      pdf={`/api/work/s/${id}/proof.pdf`}
      markdown={`/api/work/s/${id}/proof.md`}
    />
  );
}
