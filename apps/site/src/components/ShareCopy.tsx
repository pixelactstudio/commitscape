import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useMutation } from "@tanstack/react-query";
import { Share07 } from "@untitledui/icons";
import type { CopyAsk } from "@commitscape/data";
import { later } from "@commitscape/ui";
import { reasonOf } from "@commitscape/ui/arriving";
import { Button, Opening, useNotify } from "@commitscape/ui/ds";
import { shareCopy } from "#/functions/copies";
import { useSignedIn } from "#/components/Account";
import type { ShareBoxProps } from "#/components/ShareBox";

const ShareBox = later<ShareBoxProps>(() =>
  import("#/components/ShareBox").then((m) => m.ShareBox),
);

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
    error: making.error ? reasonOf(making.error) : null,
  };
}

/** Selects the link once the dialog that holds it is drawn. */
function selectSoon(field: RefObject<HTMLInputElement | null>, frames = 60) {
  requestAnimationFrame(() => {
    if (field.current) field.current.select();
    else if (frames > 0) selectSoon(field, frames - 1);
  });
}

const copyKeys = () => (/Mac|iP/.test(navigator.platform) ? "⌘ C" : "Ctrl C");

/** The Share button of a page and its dialog: what the other person will see, a link to a copy of it, and the other ways to take it out. A private repository gets its own two ways. */
export function ShareCopy({
  ask,
  search,
  label = "Share",
  private: closed,
  trigger,
}: {
  ask: CopyAsk;
  search?: string;
  label?: string;
  private?: { owner: string; name: string } | undefined;
  trigger?: (open: () => void) => ReactNode;
}) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [asSeen, setAsSeen] = useState(true);
  const [here, setHere] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const toSend = useRef(false);
  const full = (base: string) => `${base}${asSeen ? here : ""}`;
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setOpen(false);
      notify({
        text: "Link copied",
        action: { label: "Open it", onClick: () => window.open(link, "_blank", "noopener") },
      });
    } catch {
      setOpen(true);
      selectSoon(field);
      notify({
        kind: "failed",
        text: `Could not copy here. The link is selected: press ${copyKeys()}.`,
      });
    }
  };
  const send = (link: string) =>
    navigator.share({ url: link }).catch((e: Error) => {
      if (e.name !== "AbortError") void copy(link);
    });
  const { share, link, making, error } = useShareCopy(ask, {
    onLink: (base) => {
      const wanted = full(base);
      if (toSend.current) void send(wanted);
      else void copy(wanted);
      toSend.current = false;
    },
  });
  const press = (thenSend: boolean) => {
    toSend.current = thenSend;
    if (!link) share();
    else if (thenSend) void send(full(link));
    else void copy(full(link));
  };
  const opening = () => {
    setHere(search ?? window.location.search);
    setOpen(true);
  };
  return (
    <>
      {trigger ? (
        trigger(opening)
      ) : (
        <Button
          icon={Share07}
          onClick={opening}
          onPointerEnter={() => void ShareBox.load().catch(() => undefined)}
        >
          {label}
        </Button>
      )}
      <Opening open={open}>
        {(now) => (
          <ShareBox
            open={now}
            onOpenChange={setOpen}
            ask={ask}
            here={here}
            closed={closed}
            field={field}
            link={link ? full(link) : null}
            making={making}
            error={error}
            asSeen={asSeen}
            onAsSeen={setAsSeen}
            onCopyAddress={(address) => void copy(address)}
            onPress={press}
          />
        )}
      </Opening>
    </>
  );
}
