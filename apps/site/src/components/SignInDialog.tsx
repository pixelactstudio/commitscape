import { useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { DIALOG, SignInPrompt, VEIL } from "@commitscape/ui/arriving";
import { keepIntent } from "#/lib/account";
import { signIn } from "#/lib/auth-client";
import { track } from "#/lib/analytics";

export type Wanted = { next: string; intent?: { action: string; data: unknown } };

export type SignInDialogProps = { open: boolean; wanted: Wanted | null; onClose: () => void };

/** The pop-up that asks to sign in, and then does what was wanted. */
export function SignInDialog({ open, wanted, onClose }: SignInDialogProps) {
  const [state, setState] = useState<"ready" | "starting" | "failed">("ready");
  const start = async () => {
    if (!wanted) return;
    setState("starting");
    track("sign in started", { next: "pop-up" });
    if (wanted.intent) keepIntent(wanted.intent.action, wanted.intent.data);
    if (await signIn(wanted.next)) setState("failed");
  };
  const close = () => {
    setState("ready");
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(next: boolean) => !next && close()}>
      <DialogBackdrop className={VEIL} />
      <DialogContent className={`${DIALOG} sm:w-[min(440px,calc(100vw-2rem))]`}>
        <SignInPrompt
          title={
            <DialogTitle className="m-0 type-heading-20 text-primary">
              Sign in with GitHub to go on
            </DialogTitle>
          }
          starting={state === "starting"}
          failed={state === "failed"}
          onSignIn={() => void start()}
          onClose={close}
        />
      </DialogContent>
    </Dialog>
  );
}
