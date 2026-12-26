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
import { later } from "@commitscape/ui";
import { Opening } from "@commitscape/ui/ds";
import { isOpenPage } from "#/lib/access";
import { here, takeIntent } from "#/lib/account";
import type { SignInDialogProps, Wanted } from "#/components/SignInDialog";

const SignInDialog = later<SignInDialogProps>(() =>
  import("#/components/SignInDialog").then((m) => m.SignInDialog),
);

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
      <Opening open={wanted !== null}>
        {(open) => <SignInDialog open={open} wanted={wanted} onClose={() => setWanted(null)} />}
      </Opening>
    </AccountContext>
  );
}
