import { REPOSITORY_WEEKS } from "../../gallery/atlas/history";
import type { Gallery } from "../../gallery/story";
import { RepoPicture } from "./RepoPicture";

const gallery: Gallery = {
  title: "Drawings/A repository's picture",
  stories: [
    {
      name: "Every one",
      width: 610,
      node: (
        <div className="flex flex-wrap gap-4 p-4">
          {Object.entries(REPOSITORY_WEEKS).map(([name, weeks]) => (
            <RepoPicture key={name} label={name} weeks={weeks} />
          ))}
          <RepoPicture label="Not read yet" weeks={null} />
          <RepoPicture label="Three weeks old" weeks={[0, 0, 4]} />
          <RepoPicture label="Large" weeks={REPOSITORY_WEEKS.atlas ?? []} size={44} />
        </div>
      ),
    },
  ],
};

export default gallery;
