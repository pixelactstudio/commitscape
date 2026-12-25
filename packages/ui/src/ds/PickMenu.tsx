import { later } from "../later";
import type { PickBoxProps } from "./PickBox";
import { Waking } from "./Waking";

const PickBox = later<PickBoxProps>(() => import("./PickBox").then((m) => m.PickBox));

/** A button and the menu under it of which one is picked. */
export function PickMenu({ face, ...rest }: PickBoxProps) {
  return (
    <Waking has="menu" face={face} load={PickBox.load}>
      {(button) => <PickBox {...rest} face={button} />}
    </Waking>
  );
}
