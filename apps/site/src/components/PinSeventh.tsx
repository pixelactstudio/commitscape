import { Suspense } from "react";
import { later } from "@commitscape/ui";
import type { AskSeventhProps } from "#/components/AskSeventh";
import { useWantedPin } from "#/lib/pins";

const AskSeventh = later<AskSeventhProps>(() =>
  import("#/components/AskSeventh").then((m) => m.AskSeventh),
);

/** The question asked when a seventh repository is to be pinned: which of the six makes room. */
export function PinSeventh() {
  const [wanted, forget] = useWantedPin();
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <AskSeventh key={`${wanted.owner}/${wanted.name}`} onClose={forget} wanted={wanted} />
    </Suspense>
  );
}
