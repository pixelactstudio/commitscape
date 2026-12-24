import {
  createContext,
  useCallback,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Logo } from "../Logo";
import { Button } from "../Button";
import { cx } from "../cx";
import { KEYS, REPORT_KEYS, useFrameKeys } from "../keyboard";
import { KeysDialog } from "../KeysDialog";
import { Notice } from "../Notice";
import { SkeletonRow } from "../SkeletonRow";
import { Spinner } from "../Spinner";
import { useReading, useWaitSign } from "../waiting";
import type { FrameNav } from "./model";
import { PhoneNav } from "./PhoneNav";
import { Rail } from "./Rail";
import { Sidebar } from "./Sidebar";

export const ARRIVING_SKELETON_AFTER = 400;

/** True while the page the reader asked for is read and the one before is still on show. */
export const ArrivingContext = createContext(false);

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
  const arriving = useWaitSign(useContext(ArrivingContext), ARRIVING_SKELETON_AFTER, 300);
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
          {arriving && (
            <div className="sticky top-13 z-20 h-0 max-sm:top-0">
              <div className="absolute inset-x-0 top-0 h-[calc(100dvh-4.25rem)] overflow-clip bg-surface-sheet">
                <PageLoading now words="Still reading" />
              </div>
            </div>
          )}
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

/** A page that is still coming: the frame's final shape, so nothing moves when it arrives. With `now` it shows at once, as the page of a route that took more than 400 ms; otherwise after 300 ms, so a quick page shows nothing. */
export function PageLoading({
  className,
  now = false,
  words,
}: {
  className?: string;
  now?: boolean;
  words?: string;
}) {
  useReading(true);
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={words ?? "Loading"}
      className={cx("relative flex flex-col", className)}
    >
      <div aria-hidden className={cx("flex flex-col", !now && "wait-sign")}>
        <SkeletonRow shape="chart" />
        {[0, 1, 2, 3].map((i) => (
          <SkeletonRow key={i} shape="two" />
        ))}
      </div>
      <div
        aria-hidden
        className={cx(
          "pointer-events-none absolute top-3 right-4 flex items-center gap-2 text-secondary",
          !now && "wait-sign",
        )}
      >
        {words && <span className="wait-sign-late type-small-13">{words}</span>}
        <Spinner size={16} />
      </div>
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
