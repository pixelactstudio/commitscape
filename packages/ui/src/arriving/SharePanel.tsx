import { useState, type ReactNode, type Ref } from "react";
import { Code02, Download01, Link03, Printer, Share07, XClose } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { Command } from "../ds/Command";
import { cx } from "../ds/cx";
import { IconButton } from "../ds/IconButton";
import { Option } from "../ds/Option";
import { Switch } from "../ds/Switch";

export type ReadmeCard = { id: string; label: string; markdown: string; image: string };

export type SharePanelProps = {
  title: ReactNode;
  reason: string;
  onClose: () => void;
  preview?: { src: string; alt: string } | null | undefined;
  link: string | null;
  making?: boolean;
  error?: string | null | undefined;
  onCopy: () => void;
  onSend?: (() => void) | undefined;
  field?: Ref<HTMLInputElement> | undefined;
  asSeen?: { checked: boolean; detail: string; onChange: (checked: boolean) => void } | undefined;
  image?: string | null | undefined;
  readme?: ReadmeCard[] | undefined;
  pdf?: string | null | undefined;
};

/** What the other person will see, the link to send them and the ways to take it elsewhere. */
export function SharePanel({
  title,
  reason,
  onClose,
  preview,
  link,
  making = false,
  error,
  onCopy,
  onSend,
  field,
  asSeen,
  image,
  readme = [],
  pdf,
}: SharePanelProps) {
  const [embed, setEmbed] = useState(false);
  const [card, setCard] = useState(readme[0]?.id ?? "");
  const chosen = readme.find((c) => c.id === card) ?? readme[0];
  const shown = embed && chosen ? { src: chosen.image, alt: chosen.label } : preview;
  return (
    <>
      <ShareHead title={title} reason={reason} onClose={onClose} />
      <div className="flex flex-col gap-4 px-6 pt-4 pb-5 max-sm:px-4">
        {shown && (
          <figure className="flex flex-col gap-4">
            <div className="flex min-h-50 items-center justify-center rounded-lg border border-line-default bg-surface-sunken p-4">
              <img
                src={shown.src}
                alt={shown.alt}
                className="max-h-60 max-w-full rounded-md border border-line-default"
              />
            </div>
            <figcaption className="type-small-13 text-secondary">
              {embed ? "What a README shows." : "What a chat or a post shows with it."}
            </figcaption>
          </figure>
        )}
        <div className="flex gap-2 max-sm:hidden">
          <LinkField field={field} link={link} />
          <Button variant="primary" size="md" icon={Link03} loading={making} onClick={onCopy}>
            {making ? "Making it…" : "Copy link"}
          </Button>
        </div>
        {link && (
          <div className="flex sm:hidden">
            <LinkField link={link} />
          </div>
        )}
        {error && (
          <p role="alert" className="type-body-14 text-act">
            {error}
          </p>
        )}
        {asSeen && (
          <div className="flex items-center gap-4">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="type-body-14-medium text-primary">Open it as I see it now</span>
              <span className="type-small-13 text-secondary">{asSeen.detail}</span>
            </span>
            <Switch
              checked={asSeen.checked}
              onChange={asSeen.onChange}
              label="Open it as I see it now"
              hideLabel
            />
          </div>
        )}
      </div>
      {(image || readme.length > 0 || pdf) && (
        <div className="flex flex-wrap items-center gap-1 border-t border-line-default bg-surface-sunken px-3 py-3">
          {image && (
            <Button
              variant="tertiary"
              size="md"
              icon={Download01}
              href={image}
              download
              className="max-sm:h-11"
            >
              Image
            </Button>
          )}
          {readme.length > 0 && (
            <Button
              variant="tertiary"
              size="md"
              icon={Code02}
              aria-expanded={embed}
              onClick={() => setEmbed((e) => !e)}
              className="max-sm:h-11"
            >
              For a README
            </Button>
          )}
          {pdf && (
            <Button
              variant="tertiary"
              size="md"
              icon={Printer}
              href={pdf}
              download
              className="max-sm:h-11"
            >
              PDF
            </Button>
          )}
        </div>
      )}
      {embed && chosen && (
        <div className="flex flex-col gap-3 border-t border-line-default px-6 py-4 max-sm:px-4">
          {readme.length > 1 && (
            <div className="overflow-x-auto">
              <Choice
                label="Which Card"
                value={chosen.id}
                options={readme.map((c) => ({ value: c.id, label: c.label }))}
                onChange={setCard}
              />
            </div>
          )}
          <Command text={chosen.markdown} className="max-w-none" />
          <p className="type-small-13 text-tertiary">
            Put it in a README. The picture is read again every six hours.
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2 border-t border-line-default p-4 sm:hidden">
        {onSend && (
          <Button variant="primary" size="lg" full icon={Share07} loading={making} onClick={onSend}>
            Send the link
          </Button>
        )}
        <Button
          variant={onSend ? "secondary" : "primary"}
          size="lg"
          full
          icon={Link03}
          loading={making}
          onClick={onCopy}
        >
          Copy link
        </Button>
      </div>
    </>
  );
}

function ShareHead({
  title,
  reason,
  onClose,
}: {
  title: ReactNode;
  reason: string;
  onClose: () => void;
}) {
  return (
    <div className="flex items-start gap-3 pt-5 pr-4 pl-6 max-sm:pl-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title}
        <p className="type-body-14 text-secondary">{reason}</p>
      </div>
      <IconButton
        icon={XClose}
        label="Close"
        size="xs"
        onClick={onClose}
        className="max-sm:size-11"
      />
    </div>
  );
}

function LinkField({
  link,
  field,
}: {
  link: string | null;
  field?: Ref<HTMLInputElement> | undefined;
}) {
  return (
    <input
      ref={field}
      readOnly
      aria-label="Link to send"
      value={link ? link.replace(/^https?:\/\//, "") : ""}
      placeholder="Copy link makes the address"
      onFocus={(e) => e.currentTarget.select()}
      className={cx(
        "h-9 min-w-0 flex-1 rounded-md border border-line-control bg-surface-sunken px-3 type-code-12 text-primary outline-none placeholder:text-tertiary",
        "focused:border-primary focused:shadow-[0_0_0_1px_var(--text-primary)]",
      )}
    />
  );
}

export type Hours = "1" | "4" | "12";

/** Sharing a private repository: its ordinary address for those GitHub lets in, or a locked copy made on one's own computer. */
export function PrivateSharePanel({
  title,
  name,
  owner,
  address,
  onCopy,
  onClose,
  field,
}: {
  title: ReactNode;
  name: string;
  owner: string;
  address: string;
  onCopy: () => void;
  onClose: () => void;
  field?: Ref<HTMLInputElement> | undefined;
}) {
  const [who, setWho] = useState<"github" | "anybody">("github");
  const [hours, setHours] = useState<Hours>("4");
  return (
    <>
      <ShareHead title={title} reason={`${name} is private.`} onClose={onClose} />
      <fieldset className="flex flex-col gap-2 px-6 pt-4 max-sm:px-4">
        <legend className="sr-only">Who can open the link</legend>
        <Option
          name="share-who"
          className="max-w-none"
          title="The people who can open it on GitHub"
          reason={`${owner} decides who. Others see that nothing is here.`}
          checked={who === "github"}
          onChange={() => setWho("github")}
        />
        <Option
          name="share-who"
          className="max-w-none"
          title="Anybody, for a few hours"
          reason="A locked copy that you make on your own computer."
          checked={who === "anybody"}
          onChange={() => setWho("anybody")}
        />
      </fieldset>
      {who === "github" ? (
        <div className="flex gap-2 px-6 pt-4 pb-6 max-sm:flex-col max-sm:px-4">
          <LinkField field={field} link={address} />
          <Button variant="primary" size="md" icon={Link03} onClick={onCopy}>
            Copy link
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 px-6 pt-4 pb-6 max-sm:px-4">
          <div className="flex items-center justify-between gap-3">
            <span className="type-body-14 text-primary">Works for</span>
            <Choice<Hours>
              label="Works for"
              value={hours}
              options={[
                { value: "1", label: "1 hour" },
                { value: "4", label: "4 hours" },
                { value: "12", label: "12 hours" },
              ]}
              onChange={setHours}
            />
          </div>
          <div className="flex flex-col gap-2">
            <p className="type-body-14-medium text-primary">Run this in your copy of {name}</p>
            <Command text={`npx commitscape share --expires ${hours}`} className="max-w-none" />
            <p className="type-small-13 text-tertiary">
              It asks before it sends anything. The key to open it is only in the link, so we cannot
              read what we keep. After {hours === "1" ? "one hour" : `${hours} hours`} it is
              deleted.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
