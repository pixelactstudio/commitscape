import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Notice } from "@commitscape/ui/ds";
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
    <Notice
      kind="failed"
      wrap
      action={{
        label: busy ? "Opening GitHub…" : "Sign in again",
        onClick: () => {
          if (!busy) void again();
        },
      }}
    >
      GitHub no longer accepts your sign-in. Sign in again to read GitHub with your account.
    </Notice>
  );
}
