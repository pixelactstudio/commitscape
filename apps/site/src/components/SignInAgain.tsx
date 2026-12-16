import { Button } from "@astryxdesign/core/Button";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { signIn } from "#/lib/auth-client";
import { TOKEN_LOST_KEY } from "#/lib/token-lost";

const here = () =>
  typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

/** Whether any answer on this page said GitHub no longer accepts the signed-in person's token. */
export function useTokenLost(): boolean {
  return (
    useQuery({
      queryKey: TOKEN_LOST_KEY,
      queryFn: () => false,
      initialData: false,
      staleTime: Infinity,
      enabled: false,
    }).data ?? false
  );
}

/** The one notice for a GitHub sign-in GitHub no longer accepts, across the top of the page, with the way to sign in again. */
export function SignInAgain() {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    setBusy(true);
    const next = here();
    if (await signIn(next))
      globalThis.location.assign(`/sign-in?${new URLSearchParams({ next, error: "expired" })}`);
  };
  return (
    <div
      role="alert"
      className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 bg-presence-quiet-bg px-4 py-2 text-presence-quiet-ink sm:px-sheet-pad"
    >
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
        <KeyRound size={16} aria-hidden className="shrink-0" />
        <span className="t-body-m">GitHub no longer accepts your sign-in.</span>{" "}
        <span className="t-body">Sign in again to read GitHub with your account.</span>
      </span>
      <Button
        label={busy ? "Opening GitHub…" : "Sign in again"}
        variant="primary"
        size="sm"
        isDisabled={busy}
        onClick={() => void again()}
      />
    </div>
  );
}
