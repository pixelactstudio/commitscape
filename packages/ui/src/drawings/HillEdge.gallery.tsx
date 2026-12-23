import { ATLAS_WEEKS, MAYA_WEEKS } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { HillEdge } from "./HillEdge";

const gallery: Gallery = {
  title: "Drawings/Hills between sections",
  stories: [
    {
      name: "After the first screen",
      width: 1440,
      node: <HillEdge weeks={ATLAS_WEEKS} height={132} />,
    },
    {
      name: "Before the Cards",
      width: 1440,
      node: (
        <div className="bg-surface-selected">
          <HillEdge weeks={MAYA_WEEKS} height={96} />
        </div>
      ),
    },
    {
      name: "At the foot",
      width: 1440,
      node: <HillEdge weeks={ATLAS_WEEKS.slice(-364)} height={180} crest />,
    },
    {
      name: "Phone",
      width: 390,
      node: <HillEdge weeks={ATLAS_WEEKS} height={72} />,
    },
  ],
};

export default gallery;
