import { Button } from "@astryxdesign/core/Button";
import { useQuery } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { signIn } from "#/lib/auth-client";
import { TOKEN_LOST, TOKEN_LOST_KEY } from "#/lib/token-lost";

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

/** The one notice for a GitHub sign-in GitHub no longer accepts, with the way to sign in again. */
export function SignInAgain() {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-lg bg-presence-gone-bg px-4 py-3 text-presence-gone-ink"
    >
      <LogIn size={16} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 t-body">{TOKEN_LOST}</span>
      <Button label="Sign in with GitHub" variant="primary" onClick={() => void signIn(here())} />
    </div>
  );
}
