import type { ReactNode } from "react";
import { Frame, Notice, PageBar, useSiteParts, type FrameNav } from "@commitscape/ui/ds";

const LOCKED = "Locked on the machine that made it, with a key only this link holds.";

/** A Shared bundle's page in the frame a visitor sees: its name, what the link is, and its actions. */
export function SharedFrame({
  title,
  words = LOCKED,
  actions,
  children,
}: {
  title: string;
  words?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const parts = useSiteParts();
  const nav: FrameNav = {
    ...parts,
    groups: parts.others,
    others: [],
    place: "commitscape",
    page: "A shared link",
  };
  return (
    <Frame nav={nav}>
      <PageBar title={title} actions={actions} />
      <Notice kind="private">{words}</Notice>
      <div className="mx-auto flex w-full max-w-[1151px] flex-1 flex-col">{children}</div>
    </Frame>
  );
}
