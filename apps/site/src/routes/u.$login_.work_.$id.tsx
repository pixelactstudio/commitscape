import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { cappedWords, NO_COPY, PRODUCT } from "@commitscape/data";
import { SharedProofPage } from "@commitscape/ui/person";
import { sharedWorkQuery } from "#/lib/queries";

export const Route = createFileRoute("/u/$login_/work_/$id")({
  staticData: { frame: "bare" },
  loader: async ({ params, context }) => {
    try {
      const { work } = await context.queryClient.fetchQuery(sharedWorkQuery(params.id));
      if (work.login.toLowerCase() !== params.login.toLowerCase())
        throw redirect({
          to: "/u/$login/work/$id",
          params: { login: work.login, id: params.id },
          replace: true,
        });
      return { work };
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
    <div className="flex min-h-dvh flex-col items-center justify-center gap-1 bg-surface-canvas px-4 text-center">
      <h1 className="type-title-28 text-balance text-primary">This link opens nothing</h1>
      <p className="max-w-105 type-body-14 text-pretty text-secondary">
        It was deleted, or what it showed is no longer public.
      </p>
    </div>
  );
}

function SharedProof() {
  const { id } = Route.useParams();
  const { work, more } = useSuspenseQuery(sharedWorkQuery(id)).data;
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
