import { useState } from "react";
import type { Meta } from "@commitscape/data";
import { CommitView } from "../../commits/CommitView";
import { dayTitle } from "../../commits/model";
import { useCommit } from "../../commits/useCommit";
import { SkeletonRow } from "../../ds";
import { dayAt } from "../../format";
import { useTo } from "../../entityLink";
import type { Go, Route } from "../../route";
import * as to from "../../to";

/** One commit on a page of its own. */
export function OneCommit({
  sha,
  meta,
  route,
  go,
}: {
  sha: string;
  meta: Meta;
  route: Route;
  go: Go;
}) {
  const link = useTo();
  const c = useCommit(sha, meta, undefined, true);
  const [shut, setShut] = useState(false);
  const open = shut ? null : (route.path ?? c.files?.[0]?.path ?? null);
  const onOpen = (path: string | null) => {
    setShut(path === null);
    if (path === null) return;
    go({ path }, true);
    requestAnimationFrame(() =>
      document.getElementById(`file-${path}`)?.scrollIntoView({ block: "nearest" }),
    );
  };
  if (c.missing)
    return (
      <div className="flex flex-col gap-1 px-6 py-10 max-sm:px-4">
        <h2 className="type-heading-20 text-primary">No commit {sha.slice(0, 7)} here</h2>
        <p className="type-body-14 text-secondary">
          {c.missingWords ?? "Nothing in this Report's history has that id."}
        </p>
      </div>
    );
  if (c.loading || !c.title || !c.head) return <CommitLoading />;
  const written = dayAt(c.at, c.offset);
  const wrote =
    written === c.today
      ? "wrote it today"
      : written === c.today - 1
        ? "wrote it yesterday"
        : `wrote it on ${dayTitle(written, c.today).replace(/^\w+ /, "")}`;
  return (
    <CommitView
      title={c.title}
      author={{
        ...c.author,
        href: c.author.id === null ? undefined : link.href(to.person(c.author.id)),
      }}
      coauthors={c.coauthors}
      when={wrote}
      pull={
        c.pullNumber === null
          ? null
          : { number: c.pullNumber, href: link.href(to.pull(c.pullNumber)) }
      }
      github={c.github}
      body={c.body}
      journey={c.journey}
      files={c.files}
      filesTotal={c.filesTotal}
      cut={c.cut}
      totals={c.totals}
      noLines={c.linesError}
      loadingLines={c.linesPending}
      open={open}
      onOpen={onOpen}
      fileHref={(path) => link.href(to.file(path))}
      worth={c.worth}
    />
  );
}

function CommitLoading() {
  return (
    <div aria-busy className="flex flex-col">
      <div className="flex flex-col gap-4 px-6 py-7 max-sm:px-4">
        <span aria-hidden className="h-6.5 w-140 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-60 rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-180 max-w-full rounded-[3px] bg-data-track" />
      </div>
      <div className="border-t border-line-default">
        {Array.from({ length: 6 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}
