import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PRODUCT } from "@commitscape/data";
import { placeOf, problemOf, SignInScreen, signInWords } from "@commitscape/ui/arriving";
import { HOME, returnTo } from "#/lib/access";
import { signIn } from "#/lib/auth-client";
import { track } from "#/lib/analytics";

type Search = { next?: string; error?: string };

const SOURCE = "https://github.com/pixelactstudio/commitscape";

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max ? value : undefined;

export const Route = createFileRoute("/sign-in")({
  staticData: { frame: "bare" },
  validateSearch: (s: Record<string, unknown>): Search => {
    const next = text(s.next, 2000);
    const error = text(s.error, 80);
    return { ...(next ? { next } : {}), ...(error ? { error } : {}) };
  },
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ href: returnTo(search.next) });
  },
  head: () => ({
    meta: [{ title: `Sign in · ${PRODUCT}` }, { name: "robots", content: "noindex" }],
  }),
  component: SignIn,
});

function SignIn() {
  const search = Route.useSearch();
  const { public: settings } = Route.useRouteContext();
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const next = returnTo(search.next);
  const place = placeOf(next, HOME);
  const problem = problemOf(failed ?? search.error);
  const start = async () => {
    setStarting(true);
    setFailed(null);
    track("sign in started", { next });
    const code = await signIn(next);
    if (code) {
      track("sign in failed", { code });
      setFailed(code);
      setStarting(false);
    }
  };
  return (
    <SignInScreen
      place={place}
      words={signInWords(place, problem)}
      problem={problem}
      starting={starting}
      onSignIn={() => void start()}
      links={{
        docs: settings?.PUBLIC_DOCS_URL,
        source: SOURCE,
        privacy: "/privacy",
        back: settings?.PUBLIC_LANDING_URL,
        connect: `${SOURCE}#self-hosting`,
      }}
    />
  );
}
