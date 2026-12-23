import { PULL_LAND } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { PullLand } from "./PullLand";

const gallery: Gallery = {
  title: "Drawings/One pull request",
  stories: [
    {
      name: "Where it lands",
      width: 804,
      height: 432,
      node: <PullLand label="Where 2852 lands" files={PULL_LAND} height={432} />,
    },
    {
      name: "Phone",
      width: 390,
      height: 360,
      node: <PullLand label="Where 2852 lands" files={PULL_LAND} height={360} />,
    },
    {
      name: "One file",
      width: 804,
      height: 240,
      node: (
        <PullLand
          label="Where it lands"
          files={[
            { id: "src/a.ts", folder: "src", lines: 40, name: "a.ts", changed: true, pin: true },
          ]}
          height={240}
        />
      ),
    },
  ],
};

export default gallery;
