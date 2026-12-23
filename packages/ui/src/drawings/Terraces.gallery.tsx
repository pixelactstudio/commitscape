import { ATLAS_PACKAGES, MANY_PACKAGES } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { Terraces } from "./Terraces";

const gallery: Gallery = {
  title: "Drawings/Terraces",
  stories: [
    {
      name: "126 packages",
      width: 1280,
      node: <Terraces label="How far behind atlas is" packages={ATLAS_PACKAGES} />,
    },
    {
      name: "2,418 packages",
      width: 850,
      node: <Terraces label="How far behind kestrel is" packages={MANY_PACKAGES} />,
    },
    {
      name: "One package, narrow",
      width: 390,
      node: (
        <Terraces
          label="One package"
          packages={ATLAS_PACKAGES.filter((p) => p.name === "viewkit")}
        />
      ),
    },
    {
      name: "Phone, 126",
      width: 390,
      node: <Terraces label="How far behind atlas is" packages={ATLAS_PACKAGES} />,
    },
    {
      name: "No packages",
      width: 1280,
      node: <Terraces label="No packages" packages={[]} />,
    },
    {
      name: "One under the pointer",
      width: 1200,
      node: (
        <Terraces label="How far behind atlas is" packages={ATLAS_PACKAGES} active="certkit" />
      ),
    },
  ],
};

export default gallery;
