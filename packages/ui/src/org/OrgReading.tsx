import { Button, Notice, type NoticeAction } from "../ds";
import { grouped } from "../format";
import { readAllLabel, readAllNote, type Needs, type OrgData, type Reads } from "./model";

export type OrgReadingProps = {
  reads: Reads;
  total: number;
  batch: { done: number; of: number } | null;
  onReadAll?: () => void;
  readingAll?: boolean;
};

/** What reading a project adds, how many have it, and the one offer to read more, only when it can be done. */
export function OrgReading({ reads, total, batch, onReadAll, readingAll }: OrgReadingProps) {
  const waiting = reads.reading > 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line-default px-6 py-3 max-sm:px-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="type-body-14 text-primary" role="status">
          {grouped(reads.read)} of {grouped(total)} {total === 1 ? "project has" : "projects have"}{" "}
          a Report
          {waiting
            ? batch
              ? `. ${grouped(batch.done)} of ${grouped(batch.of)} you asked for ${batch.done === 1 ? "is" : "are"} read.`
              : `. ${grouped(reads.reading)} ${reads.reading === 1 ? "is" : "are"} being read now.`
            : "."}
        </p>
        <p className="type-small-13 text-secondary max-sm:type-body-14">
          {reads.readable > 0
            ? readAllNote(reads.readable)
            : "A Report tells who owns each folder, where the code is fragile and what the pull requests do."}
        </p>
      </div>
      {onReadAll && reads.readable > 0 && (
        <Button onClick={onReadAll} loading={readingAll} className="max-sm:h-11">
          {readAllLabel(reads.readable)}
        </Button>
      )}
    </div>
  );
}

export type NeedsProps = {
  needs: Needs;
  owner: string;
  onCopy?: (text: string) => void;
};

/** Private projects the GitHub App cannot read yet: what to do, in plain words, with the way to do it. */
export function OrgNeeds({ needs, owner, onCopy }: NeedsProps) {
  const actions: NoticeAction[] = [];
  if (needs.install) actions.push({ label: `Install the App on ${owner}`, href: needs.install });
  if (needs.manage) actions.push({ label: "Add them in GitHub", href: needs.manage });
  const ask = needs.ask;
  if (ask && onCopy)
    actions.push({ label: "Copy a request for an owner", onClick: () => onCopy(ask) });
  return (
    <Notice kind="private" wrap action={actions.length ? actions : undefined}>
      {needs.words}
    </Notice>
  );
}

/** GitHub's allowance for the reader's account is nearly used, so the reading stopped. */
export function OrgStopped({
  data,
  stopped,
}: {
  data: OrgData;
  stopped: NonNullable<OrgData["stopped"]>;
}) {
  const wait = Math.max(1, Math.round((stopped.resetAt - data.at) / 60));
  return (
    <Notice kind="partial" wrap>
      GitHub’s allowance for your account is nearly used, so {grouped(stopped.done)} of{" "}
      {grouped(stopped.of)} projects were read. The rest can be read in about {grouped(wait)}{" "}
      {wait === 1 ? "minute" : "minutes"}: reload then.
    </Notice>
  );
}
