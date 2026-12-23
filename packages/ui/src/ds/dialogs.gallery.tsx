import { File06, Trash01, Share07 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Sheet, Specimen } from "../../gallery/specimen";
import { Avatar } from "./Avatar";
import { DialogFooter, DialogHeader } from "./Dialog";
import { MenuItem } from "./MenuItem";
import { Option } from "./Option";
import { PaletteRow } from "./PaletteRow";
import { RepositoryTile } from "./RepositoryTile";
import { TextField } from "./TextField";
import { TOTAL } from "../../gallery/atlas";

const noop = () => {};

export default {
  title: "Components dialogs",
  stories: [
    {
      name: "All",
      width: 1316,
      node: (
        <Sheet>
          <Specimen title="Palette row" wide>
            <div className="w-164">
              <PaletteRow
                lead={<File06 size={16} />}
                title="matcher.ts"
                detail="packages/router/src"
                kind="File"
                selected
              />
              <PaletteRow
                lead={<RepositoryTile weeks={TOTAL.slice(-52)} size={24} />}
                title="atlas"
                detail="northwind"
                kind="Repository"
              />
              <PaletteRow
                lead={<Avatar name="Jordan Ellis" login={null} size={24} />}
                title="Jordan Ellis"
                detail="212 commits"
                kind="Person"
              />
            </div>
          </Specimen>
          <Specimen title="Menu item">
            <div className="w-60 rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop">
              <MenuItem icon={Share07} label="Share this page" hint="S" />
              <MenuItem icon={Share07} label="Share this page" data-preview="hover" />
              <MenuItem icon={Share07} label="Share this page" data-preview="focus" />
              <MenuItem icon={Share07} label="Share this page" disabled />
              <MenuItem icon={Trash01} label="Delete this link" harm />
              <MenuItem label="Without an icon" />
              <MenuItem
                icon={Share07}
                label="A very long thing to do that cannot fit on the line"
              />
            </div>
          </Specimen>
          <Specimen title="Text field">
            <TextField
              label="Name of the link"
              help="Anybody with the link can see it."
              placeholder="For the board"
            />
            <TextField label="Name of the link" defaultValue="For the board" data-preview="focus" />
            <TextField
              label="Name of the link"
              defaultValue="For the board"
              error="A link with this name is there already."
            />
            <TextField label="Name of the link" defaultValue="For the board" disabled />
          </Specimen>
          <Specimen title="Option">
            <div className="flex flex-col gap-2">
              <Option
                name="who"
                title="Anybody with the link"
                reason="Without an account."
                defaultChecked
              />
              <Option
                name="who"
                title="Only people who can open the repository"
                reason="Signed in with GitHub."
              />
              <Option
                name="who"
                title="Nobody"
                reason="The link stops working."
                data-preview="hover"
              />
              <Option name="who" title="Not on this repository" reason="It is private." disabled />
            </div>
          </Specimen>
          <Specimen title="Dialog header and footer" wide>
            <div className="w-120 rounded-xl border border-line-strong bg-surface-raised shadow-pop">
              <DialogHeader
                title="Share this page"
                reason="A link to what you see now, with its Window."
                onClose={noop}
              />
              <div className="h-12" />
              <DialogFooter
                note="Links can be taken back"
                cancel={noop}
                main={{ label: "Make the link", onClick: noop }}
              />
            </div>
            <div className="w-120">
              <DialogFooter
                cancel={noop}
                main={{ label: "Delete the link", onClick: noop, harm: true }}
              />
              <DialogFooter
                cancel={noop}
                main={{ label: "Delete the link", onClick: noop, harm: true, disabled: true }}
              />
              <DialogFooter
                cancel={noop}
                main={{ label: "Making", onClick: noop, loading: true }}
              />
              <DialogFooter note="Saved" onDone={noop} />
            </div>
          </Specimen>
        </Sheet>
      ),
    },
  ],
} satisfies Gallery;
