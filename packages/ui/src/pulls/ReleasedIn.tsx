import type { Released } from "@commitscape/data";
import { useLazyData } from "../data";
import { EntityLink } from "../kit/link";
import * as to from "../to";

/** The release a merged pull request or a commit first shipped in, as a link to it; nothing until it shipped, and nothing asked until `merged` says it can have. */
export function ReleasedIn({
  number,
  sha,
  merged,
}: {
  number?: number;
  sha?: string;
  merged: boolean;
}) {
  const released = useLazyData<Released>(
    merged ? "/api/released" : null,
    sha ? { sha } : { pull: number },
  );
  const tag = released.data?.stable ?? released.data?.any ?? null;
  if (!tag) return null;
  return (
    <span className="text-ink-3">
      · released in{" "}
      <EntityLink
        to={to.release(tag.name)}
        className="font-medium text-ink no-underline hover:underline"
      >
        {tag.name}
      </EntityLink>
    </span>
  );
}
