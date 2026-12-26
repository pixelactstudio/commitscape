import type { ReactNode } from "react";
import { later } from "../later";
import type { SheetBoxProps } from "./SheetBox";
import { Opening } from "./Waking";

const SheetBox = later<SheetBoxProps>(() => import("./SheetBox").then((m) => m.SheetBox));

/** A sheet that comes from the foot of a phone. */
export function Sheet({
  open,
  children,
  ...rest
}: Omit<SheetBoxProps, "children"> & { children: () => ReactNode }) {
  return (
    <Opening open={open}>
      {(now) => (
        <SheetBox {...rest} open={now}>
          {children()}
        </SheetBox>
      )}
    </Opening>
  );
}
