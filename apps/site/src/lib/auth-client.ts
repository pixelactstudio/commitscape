import type { QueryClient } from "@tanstack/react-query";
import { forgetPerson } from "#/lib/analytics";
import { HOME, returnTo, SIGN_IN } from "#/lib/access";
import { forgetRecent } from "#/lib/recent";
import { forgetViewer } from "#/lib/viewer";

const client = () => import("better-auth/client").then((m) => m.createAuthClient());

/** Signs in with GitHub and comes back to `next` (a page of this Site, else the dashboard); a failed sign-in comes back to the sign-in page. The error's code when it could not start, else null. */
export async function signIn(next?: string): Promise<string | null> {
  const back = returnTo(next);
  const answer = await client()
    .then((auth) =>
      auth.signIn.social({
        provider: "github",
        callbackURL: back === HOME ? "/" : back,
        ...(back === HOME ? { newUserCallbackURL: "/welcome" } : {}),
        errorCallbackURL: `${SIGN_IN}?${new URLSearchParams({ next: back })}`,
      }),
    )
    .catch(() => null);
  return answer === null ? "unreachable" : answer.error ? (answer.error.code ?? "unknown") : null;
}

/** Signs out and forgets the cached viewer and, in analytics, the person, and what this browser opened. Every query is stopped and dropped first, so none is asked without a session; load a new page afterwards. */
export async function signOut(queries: QueryClient) {
  const auth = await client();
  await queries.cancelQueries();
  queries.clear();
  await auth.signOut();
  forgetViewer();
  forgetPerson();
  forgetRecent();
}
