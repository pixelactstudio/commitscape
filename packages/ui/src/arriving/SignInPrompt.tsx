import type { ReactNode } from "react";
import { XClose } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { IconButton } from "../ds/IconButton";
import { HandsOver } from "./HandsOver";

/** What the pop-up that asks to sign in holds. Its words are the same wherever it opens, so they tell nothing about what was pressed. */
export function SignInPrompt({
  title,
  starting = false,
  failed = false,
  onSignIn,
  onClose,
}: {
  title: ReactNode;
  starting?: boolean;
  failed?: boolean;
  onSignIn: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <div className="flex items-start gap-3 pt-5 pr-4 pl-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {title}
          <p className="type-body-14 text-secondary">
            GitHub lets each person read so much an hour, so what you ask for is read with yours,
            and nothing starts before that.
          </p>
        </div>
        <IconButton
          icon={XClose}
          label="Close"
          size="xs"
          onClick={onClose}
          className="max-sm:size-11"
        />
      </div>
      <div className="px-6 py-5">
        <HandsOver />
      </div>
      {failed && (
        <p role="alert" className="px-6 pb-3 type-body-14 text-act">
          Signing in could not start. Check your connection and try again.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-default px-6 pt-4 pb-5 max-sm:flex-col-reverse max-sm:items-stretch">
        <Button size="md" onClick={onClose} className="max-sm:h-11">
          Not now
        </Button>
        <Button
          variant="primary"
          size="md"
          loading={starting}
          onClick={onSignIn}
          className="max-sm:h-11"
        >
          {starting ? "Opening GitHub…" : "Sign in with GitHub"}
        </Button>
      </div>
    </>
  );
}
