import { Check, Loading02 } from "@untitledui/icons";
import { cx, ringInside } from "../ds/cx";
import { Modal } from "../ds/Modal";
import { PhoneField } from "../ds/PhoneField";
import { RepositoryTile } from "../ds/RepositoryTile";
import { TextField } from "../ds/TextField";

export type Found =
  | { state: "empty" }
  | { state: "looking" }
  | { state: "found"; full: string; words: string }
  | { state: "private"; full: string }
  | { state: "none"; full: string | null }
  | { state: "failed" };

/** Adding a repository: its address, what was found under it before anything is read, then reading it. */
export function AddRepositoryDialog({
  open,
  onOpenChange,
  address,
  onAddress,
  found,
  busy,
  error,
  install,
  onRead,
  phone = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  address: string;
  onAddress: (address: string) => void;
  found: Found;
  busy: boolean;
  error?: string | null;
  install: string | null;
  onRead: () => void;
  phone?: boolean;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add a repository"
      reason="Any public one, or a private one that GitHub lets us read."
      note="You can go on working while it reads."
      cancel
      main={{
        label: "Read it",
        form: "add-repository",
        disabled: found.state !== "found",
        loading: busy,
      }}
    >
      <form
        id="add-repository"
        className="flex flex-col gap-5 max-sm:gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (found.state === "found") onRead();
        }}
      >
        {phone ? (
          <PhoneField
            label="Address"
            placeholder="github.com/owner/name"
            data-autofocus=""
            value={address}
            onChange={onAddress}
          />
        ) : (
          <TextField
            label="Address"
            help="An address, or owner and name."
            placeholder="github.com/owner/name"
            data-autofocus=""
            autoComplete="off"
            spellCheck={false}
            value={address}
            onChange={(event) => onAddress(event.target.value)}
            className="max-w-none"
          />
        )}
        <div aria-live="polite" className="flex min-h-15.5 flex-col gap-2">
          {found.state === "found" && (
            <div className="flex items-center gap-3 rounded-lg bg-surface-sunken px-3.5 py-3">
              <RepositoryTile weeks={null} size={phone ? 36 : 28} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate type-body-14-medium text-primary max-sm:type-body-16-medium">
                  {found.full}
                </span>
                <span className="type-small-13 text-secondary max-sm:type-body-14">
                  {found.words}
                </span>
              </span>
              <Check size={16} className="shrink-0 text-secondary" aria-label="Found" />
            </div>
          )}
          {found.state === "looking" && (
            <p className="flex items-center gap-2 type-small-13 text-tertiary">
              <Loading02 size={16} className="motion-safe:animate-spin" aria-hidden />
              Looking…
            </p>
          )}
          {(found.state === "private" || (found.state === "none" && found.full !== null)) && (
            <p className="type-small-13 text-secondary">
              {found.state === "private"
                ? `${found.full} is private. Let the GitHub App read it first.`
                : `GitHub shows no repository called ${found.full}. A private one needs the GitHub App.`}{" "}
              {install && (
                <a href={install} className={cx("rounded-sm text-primary underline", ringInside)}>
                  Choose private repositories
                </a>
              )}
            </p>
          )}
          {found.state === "none" && found.full === null && (
            <p className="type-small-13 text-secondary">That is not the address of a repository.</p>
          )}
          {found.state === "failed" && (
            <p className="type-small-13 text-act">GitHub did not answer. Try again.</p>
          )}
          {error && (
            <p role="alert" className="type-small-13 text-act">
              {error}
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}
