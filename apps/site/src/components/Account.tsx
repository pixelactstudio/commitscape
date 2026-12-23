import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useRouteContext } from "@tanstack/react-router";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Button, GitHubMark } from "@commitscape/ui/sheet";
import { isOpenPage } from "#/lib/access";
import { here, keepIntent, takeIntent } from "#/lib/account";
import { signIn } from "#/lib/auth-client";
import { track } from "#/lib/analytics";

type Wanted = { next: string; intent?: { action: string; data: unknown } };

type Account = {
  signedIn: boolean;
  /** Opens the pop-up that asks to sign in; afterwards they come to `next`, else back to this page. */
  ask: (wanted?: Partial<Wanted>) => void;
};

const AccountContext = createContext<Account>({ signedIn: false, ask: () => {} });

/** Whether somebody is signed in, and the pop-up that asks them to. */
export const useAccount = (): Account => useContext(AccountContext);

/** Something that needs an account: done at once for somebody signed in; for anybody else the pop-up opens first, and it is done when they are back from GitHub on this page. */
export function useSignedIn<T>(action: string, run: (data: T) => void): (data: T) => void {
  const { signedIn, ask } = useAccount();
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!signedIn) return;
    const kept = takeIntent(action);
    if (kept) latest.current(kept.data as T);
  }, [signedIn, action]);
  return useCallback(
    (data: T) => (signedIn ? latest.current(data) : ask({ intent: { action, data } })),
    [signedIn, ask, action],
  );
}

function needsAccount(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return null;
  const link = e.target instanceof Element ? e.target.closest("a") : null;
  if (!link?.href || link.target === "_blank" || link.hasAttribute("download")) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === "/" || url.pathname.startsWith("/api/") || isOpenPage(url.pathname))
    return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The account of whoever is looking: for somebody signed out, a press on a link to a page that needs an account opens the pop-up instead, whatever the page is of. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const { user } = useRouteContext({ from: "__root__" });
  const signedIn = !!user;
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const ask = useCallback<Account["ask"]>(
    (w = {}) => setWanted({ ...w, next: w.next ?? here() }),
    [],
  );
  const value = useMemo(() => ({ signedIn, ask }), [signedIn, ask]);
  const caught = (e: MouseEvent) => {
    if (signedIn) return;
    const next = needsAccount(e);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    ask({ next });
  };
  return (
    <AccountContext value={value}>
      <div className="contents" onClickCapture={caught}>
        {children}
      </div>
      <SignInDialog wanted={wanted} onClose={() => setWanted(null)} />
    </AccountContext>
  );
}

/** The pop-up that asks to sign in. Its words are the same wherever it opens, so they tell nothing about what was pressed. */
function SignInDialog({ wanted, onClose }: { wanted: Wanted | null; onClose: () => void }) {
  const [state, setState] = useState<"ready" | "starting" | "failed">("ready");
  const start = async () => {
    if (!wanted) return;
    setState("starting");
    track("sign in started", { next: "pop-up" });
    if (wanted.intent) keepIntent(wanted.intent.action, wanted.intent.data);
    if (await signIn(wanted.next)) setState("failed");
  };
  return (
    <Dialog
      open={wanted !== null}
      onOpenChange={(open: boolean) => {
        if (open) return;
        setState("ready");
        onClose();
      }}
    >
      <DialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim)" />
      <DialogContent className="fixed top-1/2 left-1/2 z-(--z-overlay) flex w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border border-rule bg-canvas p-6 shadow-overlay outline-none">
        <DialogTitle className="m-0 t-h1 text-ink">Sign in with GitHub to go on</DialogTitle>
        <p className="m-0 t-body text-ink-2 text-pretty">
          You come straight back, and what you pressed is done. commitscape only reads GitHub, with
          your own GitHub allowance.
        </p>
        {state === "failed" && (
          <p role="alert" className="m-0 t-body text-ink">
            Signing in could not start. Check your connection and try again.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            icon={GitHubMark}
            onClick={() => void start()}
            disabled={state === "starting"}
          >
            {state === "starting" ? "Opening GitHub…" : "Sign in with GitHub"}
          </Button>
          <Button onClick={onClose}>Not now</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
