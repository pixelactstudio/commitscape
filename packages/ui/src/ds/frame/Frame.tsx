import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { Logo } from "../../components/Logo";
import { Button } from "../Button";
import { cx } from "../cx";
import { KEYS, REPORT_KEYS, useFrameKeys } from "../keyboard";
import { KeysDialog } from "../KeysDialog";
import { Notice } from "../Notice";
import { SkeletonRow } from "../SkeletonRow";
import type { FrameNav } from "./model";
import { PhoneNav } from "./PhoneNav";
import { Rail } from "./Rail";
import { Sidebar } from "./Sidebar";

const watchOnline = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

/** The page frame: the sidebar, or the rail, or the bar at the foot, and the raised sheet the page stands on. All three are drawn by the server and the width picks one. */
export function Frame({ nav, children }: { nav: FrameNav; children: ReactNode }) {
  const online = useSyncExternalStore(
    watchOnline,
    () => navigator.onLine,
    () => true,
  );
  const [keys, setKeys] = useState(false);
  const showKeys = useCallback(() => setKeys(true), []);
  useFrameKeys({ onSearch: nav.onSearch, onKeys: showKeys });
  return (
    <div className="flex min-h-dvh w-full min-w-0 bg-surface-canvas">
      <Sidebar nav={nav} className="sticky top-0 hidden h-dvh min-[68.75rem]:flex" />
      <Rail nav={nav} className="sticky top-0 hidden h-dvh sm:flex min-[68.75rem]:hidden" />
      <div className="flex min-w-0 flex-1 flex-col max-sm:pb-19 sm:py-2 sm:pr-2">
        <main
          id="main"
          tabIndex={-1}
          className="flex min-w-0 flex-1 flex-col overflow-clip bg-surface-sheet outline-none sm:rounded-xl sm:border sm:border-line-default"
        >
          {!online && <Notice kind="offline">No connection. What you see was read earlier.</Notice>}
          {nav.visitor && nav.visitor.bar !== false && (
            <div className="flex items-center gap-3 border-b border-line-default bg-surface-canvas py-3 pr-3 pl-4 sm:hidden">
              <Logo size={28} />
              <p className="min-w-0 flex-1 type-body-14 text-secondary">
                commitscape draws what happened in a repository
              </p>
              <Button size="lg" onClick={nav.visitor.onSignIn}>
                Sign in
              </Button>
            </div>
          )}
          {children}
        </main>
      </div>
      <PhoneNav nav={nav} className="fixed inset-x-0 bottom-0 sm:hidden" />
      <KeysDialog
        open={keys}
        onOpenChange={setKeys}
        keys={nav.switcher?.kind === "repository" ? [...KEYS, ...REPORT_KEYS] : KEYS}
      />
    </div>
  );
}

/** A page that is still coming: the frame's final shape, so nothing moves when it arrives. */
export function PageLoading({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className={cx("flex flex-col", className)}
    >
      <SkeletonRow shape="chart" />
      {[0, 1, 2, 3].map((i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}

/** A page that could not be read: the words in place, and the way to try again. */
export function PageFailed({ words, onRetry }: { words: string; onRetry?: () => void }) {
  return (
    <Notice kind="failed" action={onRetry ? { label: "Try again", onClick: onRetry } : undefined}>
      {words}
    </Notice>
  );
}
