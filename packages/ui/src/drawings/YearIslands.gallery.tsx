import { END_DAY, ELEVEN_REPOS, JORDAN_REPOS, MANY_REPOS } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { YearIslands } from "./YearIslands";

const gallery: Gallery = {
  title: "Drawings/Islands of a year",
  stories: [
    {
      name: "Eleven commits",
      width: 400,
      height: 230,
      node: (
        <YearIslands label="A year" repos={ELEVEN_REPOS} end={END_DAY} height={230} />
      ),
    },
    {
      name: "Normal",
      width: 400,
      height: 230,
      node: (
        <YearIslands label="Jordan's year" repos={JORDAN_REPOS} end={END_DAY} height={230} />
      ),
    },
    {
      name: "223 repositories",
      width: 400,
      height: 230,
      node: (
        <YearIslands label="A year" repos={MANY_REPOS} end={END_DAY} height={230} />
      ),
    },
    {
      name: "Phone",
      width: 390,
      height: 300,
      node: (
        <YearIslands label="Jordan's year" repos={JORDAN_REPOS} end={END_DAY} height={300} />
      ),
    },
    {
      name: "Nothing",
      width: 400,
      height: 230,
      node: <YearIslands label="A year" repos={[]} end={END_DAY} height={230} />,
    },
  ],
};

export default gallery;
