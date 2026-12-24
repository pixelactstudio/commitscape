import { useEffect, useMemo, useRef } from "react";
import type { Identity } from "@commitscape/data";
import { Avatar, Button } from "../ds";
import { num } from "../drawings/format";
import { Rings } from "../drawings/Rings";
import type { RingYear } from "../drawings/rings-geometry";
import { qrModules, qrPath } from "./qr";

const QUIET = 4;

/** A QR code on white with the margin a camera needs, the same in both themes. */
export function QrCode({ text, size = 204 }: { text: string; size?: number }) {
  const { path, side } = useMemo(() => {
    const modules = qrModules(text);
    return { path: qrPath(modules), side: modules.length };
  }, [text]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-QUIET} ${-QUIET} ${side + QUIET * 2} ${side + QUIET * 2}`}
      role="img"
      aria-label={`A code for a camera that opens ${text}`}
      shapeRendering="crispEdges"
      className="block max-w-full"
    >
      <rect x={-QUIET} y={-QUIET} width={side + QUIET * 2} height={side + QUIET * 2} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}

export type ShowItProps = {
  identity: Identity;
  years: readonly RingYear[];
  /** Of the last 12 months, in public; null while they are read. */
  contributions: number | null;
  /** The address the code opens: a copy anybody can read, or null while it is being made. */
  link: string | null;
  error: string | null;
  onDone: () => void;
};

/** Your profile held out to somebody across the table: the rings, and a code their camera opens. */
export function ShowIt({ identity, years, contributions, link, error, onDone }: ShowItProps) {
  const name = identity.name ?? identity.login;
  return (
    <div className="flex min-h-dvh w-full flex-col items-center bg-surface-canvas">
      <div aria-hidden className="flex h-89 w-full max-w-97.5 justify-center overflow-hidden">
        <div className="-mt-32 w-120 shrink-0">
          <Rings years={years} size={480} label="Your years" still />
        </div>
      </div>
      <div className="relative flex w-full max-w-97.5 flex-1 flex-col gap-5 rounded-t-2xl border border-line-default bg-surface-raised p-6">
        <div className="flex items-center gap-3.5">
          <Avatar login={identity.login} name={name} size={52} />
          <div className="flex min-w-0 flex-col">
            <h1 id="show-it-title" className="type-title-28 break-words text-primary">
              {name}
            </h1>
            <p className="type-body-14 text-secondary">
              {contributions === null
                ? "Public work only"
                : `${num(contributions)} contributions in 12 months`}
            </p>
          </div>
        </div>
        <div className="mx-auto grid size-64 place-items-center overflow-hidden rounded-lg bg-surface-sunken">
          {link ? (
            <QrCode text={link} size={256} />
          ) : (
            <p
              role={error ? "alert" : "status"}
              className="px-4 text-center type-body-14 text-secondary"
            >
              {error ?? "Making a link anybody can open"}
            </p>
          )}
        </div>
        <p className="mx-auto max-w-70 text-center type-body-14 text-tertiary">
          A camera opens the public profile. No account is needed.
        </p>
        <Button size="lg" full onClick={onDone} className="mt-auto">
          Done
        </Button>
      </div>
    </div>
  );
}

/** The page above, over everything else, closed with Done or Escape. */
export function ShowItDialog(props: ShowItProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="show-it-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onDone();
      }}
      className="m-0 size-full max-h-none max-w-none overflow-y-auto border-0 bg-surface-canvas p-0 text-primary"
    >
      <ShowIt {...props} />
    </dialog>
  );
}
