import { useState } from "react";
import { Check, XClose } from "@untitledui/icons";
import { Command } from "../ds/Command";
import { Modal } from "../ds/Modal";
import { TextField } from "../ds/TextField";

/** Names a new token before it is made. */
export function MakeTokenDialog({
  open,
  onOpenChange,
  busy,
  error,
  onMake,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  error?: string | null;
  onMake: (name: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Make a token"
      reason="For the command line, or for a tool that reads on your behalf."
      note="It reads, and changes nothing."
      cancel
      main={{
        label: "Make the token",
        form: "make-token",
        disabled: name.trim() === "",
        loading: busy,
      }}
    >
      <form
        id="make-token"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) onMake(name.trim());
        }}
      >
        <TextField
          label="Name"
          help="Only you see this name."
          error={error ?? undefined}
          value={name}
          maxLength={200}
          data-autofocus=""
          className="max-w-none"
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </Modal>
  );
}

/** A new token, shown this one time: it closes only by saying you have it. */
export function NewTokenDialog({ token, onDone }: { token: string | null; onDone: () => void }) {
  return (
    <Modal
      open={token !== null}
      onOpenChange={(next) => !next && onDone()}
      title="Copy your new token"
      reason="We keep only a fingerprint of it, so it is shown this one time."
      closable={false}
      note="You can revoke it under Settings."
      main={{ label: "I have it", onClick: onDone }}
    >
      {token !== null && (
        <div data-testid="new-token" className="flex flex-col gap-3">
          <Command text={token} copyLabel="Copy the token" className="max-w-none" />
          <p className="type-small-13 text-secondary">
            Your tool sends it with every question, as Authorization: Bearer.
          </p>
        </div>
      )}
    </Modal>
  );
}

const Goes = ({ kept, children }: { kept: boolean; children: string }) => {
  const Mark = kept ? Check : XClose;
  return (
    <li className="flex gap-2.5 type-body-14 text-primary">
      <Mark
        size={16}
        className={kept ? "mt-0.5 shrink-0 text-secondary" : "mt-0.5 shrink-0 text-act"}
        aria-label={kept ? "Stays:" : "Goes:"}
      />
      {children}
    </li>
  );
};

/** What goes and what stays, then the person's name before the button wakes. */
export function DeleteAccountDialog({
  open,
  onOpenChange,
  word,
  tokens,
  busy,
  error,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  word: string;
  tokens: number;
  busy: boolean;
  error?: string | null;
  onDelete: () => void;
}) {
  const [typed, setTyped] = useState("");
  const right = typed.trim().toLowerCase() === word.toLowerCase();
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setTyped("");
        onOpenChange(next);
      }}
      title="Delete your account"
      reason="There is no way back from this."
      cancel
      main={{
        label: "Delete my account",
        form: "delete-account",
        harm: true,
        disabled: !right,
        loading: busy,
      }}
    >
      <ul className="flex flex-col gap-2">
        <Goes kept={false}>Your sign-in here, your settings and your choices</Goes>
        <Goes kept={false}>Every link you made</Goes>
        <Goes kept={false}>
          {tokens === 1 ? "Your token" : tokens > 1 ? `Your ${tokens} tokens` : "Your tokens"}
        </Goes>
        <Goes kept={false}>
          What we read of your private repositories, and the Reports you connected
        </Goes>
        <Goes kept>Public Reports of repositories stay</Goes>
        <Goes kept>Nothing on GitHub changes</Goes>
      </ul>
      <form
        id="delete-account"
        onSubmit={(event) => {
          event.preventDefault();
          if (right) onDelete();
        }}
      >
        <TextField
          label={`Type ${word} to go on`}
          error={error ?? undefined}
          value={typed}
          data-autofocus=""
          className="max-w-none"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
        />
      </form>
    </Modal>
  );
}
