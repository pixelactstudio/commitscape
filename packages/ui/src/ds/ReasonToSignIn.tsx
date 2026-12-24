import { Button } from "./Button";
import { cx } from "./cx";

/** The one place on a page that offers an account by itself, with the one reason: yourself in what you are looking at. */
export function ReasonToSignIn({
  repository,
  reason,
  onSignIn,
  className,
}: {
  repository: string;
  reason?: string | undefined;
  onSignIn: () => void;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex flex-col gap-3 rounded-lg border border-line-default bg-surface-sheet p-3",
        className,
      )}
    >
      <p className="type-small-13 text-primary">
        {reason ??
          `See yourself in ${repository}: your commits in blue, your place, and what waits for you.`}
      </p>
      <Button size="sm" full onClick={onSignIn}>
        Sign in with GitHub
      </Button>
    </div>
  );
}
