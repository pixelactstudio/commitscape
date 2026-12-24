import type { ReactElement, ReactNode } from "react";
import { later } from "../later";
import type { PopoverBoxProps } from "./PopoverBox";
import { Waking } from "./Waking";

const PopoverBox = later<PopoverBoxProps>(() => import("./PopoverBox").then((m) => m.PopoverBox));

/** A button and the panel it opens under it; `needs` fetches what the panel is drawn with, along with the code that opens it. */
export function Popped({
  face,
  open,
  needs,
  children,
  ...rest
}: Omit<PopoverBoxProps, "children"> & {
  face: ReactElement;
  needs?: () => Promise<void>;
  children: () => ReactNode;
}) {
  const load = async () => {
    await Promise.all([PopoverBox.load(), needs?.()]);
  };
  return (
    <Waking has="dialog" face={face} load={load} open={open}>
      {(button, put) => (
        <PopoverBox {...rest} face={button} open={open && put}>
          {children()}
        </PopoverBox>
      )}
    </Waking>
  );
}
