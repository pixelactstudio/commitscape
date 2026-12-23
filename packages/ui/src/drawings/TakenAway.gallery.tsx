import { ATLAS_LAND, huge, NINE_FILES, standingWithout } from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { TakenAway } from "./TakenAway";

const LIVING = ATLAS_LAND.filter((f) => !f.deleted);
const THREE = LIVING.filter((f) => ["render", "router", "devtools"].includes(f.folder));
const WITHOUT_JORDAN = standingWithout("jordan");

const KESTREL = () =>
  huge(
    164_000,
    ["tests", "server", "compiler", "runtime", "adapters", "devtools", "bench"],
    9,
  );

const gallery: Gallery = {
  title: "Drawings/Somebody taken away",
  stories: [
    {
      name: "Nine files",
      width: 400,
      height: 200,
      node: (
        <TakenAway
          label="Nothing goes"
          files={NINE_FILES.map((f) => ({ ...f, folder: "src" }))}
          standing={() => "stays"}
          height={200}
          rise={26}
        />
      ),
    },
    {
      name: "Three folders without Jordan",
      width: 400,
      height: 210,
      node: (
        <TakenAway
          label="atlas without Jordan"
          files={THREE}
          standing={WITHOUT_JORDAN(THREE)}
          height={210}
          rise={26}
          layout={{ turn: 0.6, gap: 2.4 }}
          top={24}
        />
      ),
    },
    {
      name: "164,000 files",
      width: 400,
      height: 210,
      node: (
        <TakenAway
          label="kestrel without Jordan"
          files={KESTREL()}
          standing={(i) => (i % 17 === 0 ? "goes" : i % 9 === 0 ? "none" : "stays")}
          height={210}
          rise={12}
          named={30_000}
          layout={{ turn: 0.6, gap: 2.6 }}
          top={22}
        />
      ),
    },
    {
      name: "Phone",
      width: 390,
      height: 480,
      node: (
        <TakenAway
          label="atlas without Jordan"
          files={LIVING}
          standing={WITHOUT_JORDAN(LIVING)}
          height={480}
        />
      ),
    },
  ],
};

export default gallery;
