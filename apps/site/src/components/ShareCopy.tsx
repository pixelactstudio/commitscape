import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import type { CopyAsk } from "@commitscape/data";
import { Button } from "@commitscape/ui/sheet";
import { shareCopy } from "#/functions/copies";
import { useSignedIn } from "#/components/Account";
import { useToast } from "#/lib/toast";

export type Sharing = {
  /** Makes the Copy, or asks to sign in first and makes it afterwards. */
  share: () => void;
  /** The whole address of the Copy, once it is made. */
  link: string | null;
  making: boolean;
  error: string | null;
};

/** Shares what is on screen as a Copy anybody with its link can open. `search` opens it as it is seen now, on this screen and Window. */
export function useShareCopy(
  ask: CopyAsk,
  options: { search?: string; onLink?: (link: string) => void } = {},
): Sharing {
  const making = useMutation({
    mutationFn: async (wanted: { ask: CopyAsk; search: string }) => {
      const { path } = await shareCopy({ data: wanted.ask });
      return `${window.location.origin}${path}${wanted.search}`;
    },
    onSuccess: (link) => options.onLink?.(link),
  });
  const share = useSignedIn<{ ask: CopyAsk; search: string }>(`share:${ask.kind}`, (wanted) =>
    making.mutate(wanted),
  );
  return {
    share: () => share({ ask, search: options.search ?? "" }),
    link: making.data ?? null,
    making: making.isPending,
    error: making.error?.message ?? null,
  };
}

/** A plain button that makes a Copy and copies its link; the link is shown beside it when the clipboard refuses it. */
export function ShareCopy({
  ask,
  search,
  label = "Copy link",
  compact = false,
  trigger,
}: {
  ask: CopyAsk;
  search?: string;
  label?: string;
  compact?: boolean;
  trigger?: (share: () => void, making: boolean) => ReactNode;
}) {
  const toast = useToast();
  const [shown, setShown] = useState<string | null>(null);
  const { share, making, error } = useShareCopy(ask, {
    ...(search === undefined ? {} : { search }),
    onLink: (link) =>
      void Promise.resolve(
        navigator.clipboard?.writeText(link) ?? Promise.reject(new Error()),
      ).then(
        () => toast("Link copied. It keeps this as it is now, and anybody with it can open it."),
        () => setShown(link),
      ),
  });
  return (
    <>
      {trigger ? (
        trigger(share, making)
      ) : (
        <Button icon={Link2} label={label} onClick={share} disabled={making}>
          {compact ? undefined : making ? "Making the link…" : label}
        </Button>
      )}
      {error && (
        <span role="alert" className="t-small text-ink-2">
          {error}
        </span>
      )}
      {shown && (
        <input
          readOnly
          aria-label="Link to copy"
          value={shown}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 w-72 max-w-full rounded-lg border border-rule bg-canvas px-2 t-small text-ink"
        />
      )}
    </>
  );
}
