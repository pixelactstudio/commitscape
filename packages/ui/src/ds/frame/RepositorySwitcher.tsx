import { useState } from "react";
import { later } from "../../later";
import { Popped } from "../Popped";
import { Switcher } from "../Switcher";
import type { SwitcherModel } from "./model";
import type { SwitcherPanelProps } from "./SwitcherPanel";

const SwitcherPanel = later<SwitcherPanelProps>(() =>
  import("./SwitcherPanel").then((m) => m.SwitcherPanel),
);

/** The switcher and the list it opens beside it. */
export function RepositorySwitcher({ model }: { model: SwitcherModel }) {
  const [open, setOpen] = useState(false);
  const face = (
    <Switcher
      kind={model.kind}
      name={model.name}
      owner={model.owner}
      weeks={model.weeks}
      login={model.login}
    />
  );
  if (model.choices.length === 0 && !model.add) return face;
  return (
    <Popped
      open={open}
      onOpenChange={setOpen}
      align="start"
      className="z-50 flex w-72 flex-col rounded-xl border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
      needs={SwitcherPanel.load}
      face={face}
    >
      {() => <SwitcherPanel model={model} onPick={() => setOpen(false)} />}
    </Popped>
  );
}
