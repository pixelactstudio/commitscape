import type { ReactNode } from "react";
import { later } from "../later";
import type { DialogAction } from "./Dialog";
import { Opening } from "./Waking";

export type ModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  reason?: ReactNode;
  width?: number;
  closable?: boolean;
  note?: ReactNode;
  main?: DialogAction;
  cancel?: boolean;
  onDone?: () => void;
  children?: ReactNode;
  bodyClassName?: string;
};

const ModalBox = later<ModalProps>(() => import("./ModalBox").then((m) => m.ModalBox));

/** A dialog that asks one thing: a box in the middle, a sheet from the foot on a phone. It gives the focus to what is marked `data-autofocus` and gives it back after; with `closable` off it has no cross, a press beside it does nothing and Escape only moves to its button. */
export function Modal({ open, ...rest }: ModalProps) {
  return <Opening open={open}>{(now) => <ModalBox {...rest} open={now} />}</Opening>;
}
