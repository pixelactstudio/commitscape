import { Share07, Trash01 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Button } from "./Button";
import { PageFailed, PageLoading } from "./frame/Frame";
import { KEYS, REPORT_KEYS } from "./keyboard";
import { KeysDialog } from "./KeysDialog";
import { Menu } from "./Menu";

const noop = () => {};

const menu = (
  <div className="flex justify-end p-6">
    <Menu
      label="What to do with this repository"
      open
      onOpenChange={noop}
      trigger={<Button>Repository</Button>}
      items={[
        { id: "share", label: "Share this page", icon: Share07, letter: "s" },
        { id: "unpin", label: "Unpin" },
        null,
        { id: "delete", label: "Delete this link", icon: Trash01, harm: true },
      ]}
    />
  </div>
);

const keys = <KeysDialog open onOpenChange={noop} keys={[...KEYS, ...REPORT_KEYS]} />;

export default {
  title: "Components popups",
  stories: [
    { name: "A menu", width: 480, height: 320, node: menu },
    { name: "A menu on a phone", width: 390, height: 320, node: menu },
    { name: "The keys", width: 1440, height: 900, node: keys },
    { name: "The keys on a phone", width: 390, height: 844, node: keys },
    { name: "A page loading", width: 1180, node: <PageLoading /> },
    { name: "A page loading on a phone", width: 390, node: <PageLoading /> },
    {
      name: "A page that failed",
      width: 1180,
      node: <PageFailed words="This page could not be read." onRetry={noop} />,
    },
    {
      name: "A page that failed on a phone",
      width: 390,
      node: <PageFailed words="This page could not be read." onRetry={noop} />,
    },
  ],
} satisfies Gallery;
