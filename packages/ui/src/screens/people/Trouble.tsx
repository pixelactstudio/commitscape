import { Notice } from "../../ds";

/** What stands where the people could not be read, in every state they can fail in. */
export function PeopleTrouble({ missing, onRetry }: { missing: boolean; onRetry: () => void }) {
  return missing ? (
    <Notice kind="old">This Report was written before commitscape counted this.</Notice>
  ) : (
    <Notice kind="failed" action={{ label: "Try again", onClick: onRetry }}>
      The people could not be read.
    </Notice>
  );
}
