import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useQuery } from "@tanstack/react-query";
import { GitPullRequest, Tag } from "lucide-react";
import type { CommitDetail } from "@commitscape/data";
import { date, grouped, many } from "../format";
import { gitKey, useGitOptional } from "../git/source";
import { EntityLink, PersonLink } from "../kit/link";
import type { Go } from "../route";
import { Badge, FileCell, Signed } from "../sheet/atoms";
import { Button } from "../sheet/controls";
import { GitHubMark } from "../sheet/icons";
import { ChecksBadge } from "../pulls/Closes";
import * as to from "../to";

const CHANGE_WORDS: Record<CommitDetail["files"][number]["change"], string> = {
  added: "Added",
  modified: "Changed",
  deleted: "Deleted",
  renamed: "Renamed",
};

/** One commit beside the screen, opened by the address's `sha`: who made it, its files, its pull request and the release it shipped in. Nothing where the Site keeps no git data. */
export function CommitSheet({ sha, go }: { sha: string | undefined; go: Go }) {
  const git = useGitOptional();
  const found = useQuery({
    queryKey: git ? gitKey(git, "commit", sha ?? "") : ["commit", sha],
    queryFn: () => (git ? git.commit(sha ?? "") : Promise.reject(new Error("No git data."))),
    enabled: !!git && !!sha,
    staleTime: Infinity,
    retry: false,
  });
  if (!git || !sha) return null;
  const close = (open: boolean) => !open && go({ sha: undefined }, true);
  const c = found.data;
  return (
    <Dialog
      isOpen
      onOpenChange={close}
      width="min(520px, 100vw)"
      maxHeight="100dvh"
      position={{ top: 0, bottom: 0, end: 0 }}
      padding={0}
    >
      <div className="px-5 pt-5">
        <DialogHeader
          title={c ? c.subject : `Commit ${sha.slice(0, 7)}`}
          subtitle={c ? `${c.sha.slice(0, 7)} · ${date(c.at)}` : undefined}
          onOpenChange={close}
        />
      </div>
      <div className="flex flex-col gap-5 px-5 pt-4 pb-5" data-commit-sheet>
        {found.isError ? (
          <>
            <p className="m-0 t-body text-ink-2">
              {found.error instanceof Error ? found.error.message : "The commit could not be read."}
            </p>
            <Button
              icon={GitHubMark}
              href={`${git.github}/commit/${encodeURIComponent(sha)}`}
              external
              className="self-start"
            >
              Open it on GitHub
            </Button>
          </>
        ) : !c ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
            <Skeleton height={16} width={260} radius={1} />
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} height={28} index={i} />
            ))}
          </div>
        ) : (
          <Detail c={c} />
        )}
      </div>
    </Dialog>
  );
}

function Detail({ c }: { c: CommitDetail }) {
  return (
    <>
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 t-body text-ink-2">
        {c.person ? (
          <PersonLink id={c.person.id} className="font-medium text-ink">
            {c.person.name}
          </PersonLink>
        ) : (
          <span>Someone unknown</span>
        )}
        <Badge>{c.scope ? `${c.kind}, ${c.scope}` : c.kind}</Badge>
        {c.merge && <Badge>Merge</Badge>}
        {!c.mainline && <Badge outline>Not on the default branch</Badge>}
        <Signed added={c.added} removed={c.removed} short />
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {c.pull && (
          <EntityLink
            to={to.pull(c.pull.number)}
            title={c.pull.title ?? undefined}
            className="inline-flex min-w-0 items-center gap-1.5 t-body text-ink no-underline hover:underline"
          >
            <GitPullRequest size={14} aria-hidden className="text-ink-3" />
            <span className="truncate">
              #{c.pull.number}
              {c.pull.title ? ` ${c.pull.title}` : ""}
            </span>
          </EntityLink>
        )}
        {c.checks && (
          <ChecksBadge
            state={c.checks.state}
            title={
              c.checks.head
                ? `The checks on this commit, the last of #${c.checks.pull}`
                : `The checks on the last commit of #${c.checks.pull}`
            }
          />
        )}
        {c.released && (
          <EntityLink
            to={to.release(c.released)}
            className="inline-flex items-center gap-1.5 t-body text-ink no-underline hover:underline"
          >
            <Tag size={14} aria-hidden className="text-ink-3" />
            Released in {c.released}
          </EntityLink>
        )}
        <span className="ms-auto">
          <Button size="sm" variant="ghost" icon={GitHubMark} href={c.link} external>
            On GitHub
          </Button>
        </span>
      </div>
      <section aria-label="Files" className="flex flex-col gap-1">
        <h3 className="m-0 t-small-m text-ink-2">{many(c.filesTotal, "file", "files")}</h3>
        {c.files.map((f) => (
          <div key={f.path} className="flex min-h-8 items-center gap-2">
            <span className="min-w-0 flex-1">
              <FileCell path={f.path} to={f.change === "deleted" ? undefined : to.file(f.path)} />
            </span>
            <span className="t-small text-ink-3">{CHANGE_WORDS[f.change]}</span>
          </div>
        ))}
        {c.filesTotal > c.files.length && (
          <span className="t-small text-ink-3">
            {grouped(c.filesTotal - c.files.length)} more not listed
          </span>
        )}
      </section>
    </>
  );
}
