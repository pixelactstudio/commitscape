import type { Released } from "@commitscape/data";
import { useLazyData } from "../data";
import { EntityLink } from "../kit/link";
import * as to from "../to";

/** The release a merged pull request first shipped in, as a link to it; nothing until it shipped. */
export function ReleasedIn({ number, merged }: { number: number; merged: boolean }) {
  const released = useLazyData<Released>(merged ? "/api/released" : null, { pull: number });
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
