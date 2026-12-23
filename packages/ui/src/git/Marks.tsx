import { memo } from "react";
import { slotClass } from "./highlight";

/** A line of code as its pieces, each coloured by what it is in its language; the plain text while there are no pieces. */
export const Marks = memo(function Marks({
  pieces,
  plain,
}: {
  pieces: readonly [string, number][] | undefined;
  plain: string;
}) {
  if (!pieces) return plain || " ";
  return pieces.map(([text, slot], i) =>
    slot ? (
      <span key={i} className={slotClass(slot)}>
        {text}
      </span>
    ) : (
      text
    ),
  );
});
