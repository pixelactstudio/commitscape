import { ATLAS_BRANCHES, MANY_BRANCHES } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { Drift } from "./Drift";

const gallery: Gallery = {
  title: "Drawings/Drift",
  stories: [
    {
      name: "Twelve branches",
      width: 1280,
      height: 460,
      node: <Drift label="Every branch of atlas" branches={ATLAS_BRANCHES} height={460} />,
    },
    {
      name: "3,906 branches",
      width: 850,
      height: 420,
      node: (
        <Drift
          label="Every branch of kestrel"
          branches={MANY_BRANCHES}
          height={420}
          seed={4}
          words={false}
        />
      ),
    },
    {
      name: "One branch, narrow",
      width: 390,
      height: 440,
      node: (
        <Drift label="One branch" branches={[ATLAS_BRANCHES[0]!]} height={440} words={false} />
      ),
    },
    {
      name: "Phone, twelve",
      width: 390,
      height: 640,
      node: <Drift label="Every branch of atlas" branches={ATLAS_BRANCHES} height={640} />,
    },
    {
      name: "No branches",
      width: 1280,
      height: 460,
      node: <Drift label="No branches" branches={[]} height={460} />,
    },
    {
      name: "One under the pointer",
      width: 1200,
      height: 460,
      node: (
        <Drift
          label="Every branch of atlas"
          branches={ATLAS_BRANCHES}
          height={460}
          active="manifest-reader"
        />
      ),
    },
  ],
};

export default gallery;
