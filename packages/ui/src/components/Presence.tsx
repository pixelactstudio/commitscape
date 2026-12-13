import type { Presence } from "@commitscape/data";
import { date } from "../format";
import { Pill, type PillTone } from "../kit/primitives";

const WORDS: Record<Presence, [string, string, PillTone]> = {
  active: ["active", "Active, a commit in the last 180 days", "quiet"],
  quiet: ["quiet", "Quiet for 180 to 365 days", "neutral"],
  gone: ["left", "Gone, no commit in the last 365 days", "warning"],
};

/** Whether a person is Active, Quiet or Gone at the anchor, with their last default-branch commit on hover; nothing for an answer written before people had a state. */
export function PresenceBadge({
  state,
  last,
}: {
  state: Presence | null | undefined;
  last?: number | null;
}) {
  if (!state) return null;
  const [word, meaning, tone] = WORDS[state];
  const when = last
    ? `last commit on the default branch ${date(last)}`
    : "no commit on the default branch";
  return (
    <Pill tone={tone} title={`${meaning}: ${when}`}>
      {word}
    </Pill>
  );
}
