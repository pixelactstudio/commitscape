import {
  ATLAS_LAND,
  EIGHTY_THOUSAND,
  HEAT_TONES,
  NINE_FILES,
  SIX_NAMES,
  type AtlasLandFile,
} from "../../gallery/atlas/drawings";
import type { Gallery } from "../../gallery/story";
import { grouped } from "../format";
import { FilesLand, type FilesLandProps } from "./FilesLand";

type Props = Partial<FilesLandProps> & { files: readonly AtlasLandFile[]; height: number };

function Land({ files, height, ...rest }: Props) {
  return (
    <FilesLand
      label="Every file as land"
      files={files}
      height={height}
      tone={(i, l) => HEAT_TONES[Math.max(...l.columns[i]!.files.map((f) => files[f]!.heat))]!}
      describe={(i, l) => {
        const column = l.columns[i]!;
        const first = files[column.files[0]!]!;
        return {
          title: column.files.length === 1 ? first.name : `${grouped(column.files.length)} files`,
          detail: `${grouped(column.lines)} lines`,
        };
      }}
      names={(island, l) => ({
        name: l.islands[island]!.name,
        detail: grouped(l.islands[island]!.files),
      })}
      nameSize="small"
      {...rest}
    />
  );
}

const gallery: Gallery = {
  title: "Drawings/Files as land",
  stories: [
    {
      name: "Nine files",
      width: 360,
      height: 380,
      node: <Land files={NINE_FILES} height={380} rise={70} layout={{ turn: 5.7, gap: 3 }} />,
    },
    {
      name: "1,906 files",
      width: 480,
      height: 380,
      node: (
        <Land
          files={ATLAS_LAND}
          height={380}
          rise={30}
          top={24}
          bottom={24}
          layout={{ turn: 5.7, gap: 3 }}
        />
      ),
    },
    {
      name: "80,000 files",
      width: 480,
      height: 380,
      node: (
        <Land
          files={EIGHTY_THOUSAND()}
          height={380}
          rise={18}
          layout={{ turn: 2.2, gap: 2.6 }}
          names={(island, l) =>
            island < 6
              ? {
                  name: SIX_NAMES[island]!,
                  detail: grouped(l.islands[island]!.files),
                }
              : null
          }
        />
      ),
    },
    {
      name: "Terrain still",
      width: 858,
      height: 828,
      node: <Land files={ATLAS_LAND} height={828} rise={44} top={122} bottom={92} nameSize="body" />,
    },
    {
      name: "Phone",
      width: 390,
      height: 560,
      node: <Land files={ATLAS_LAND} height={560} layout={{ turn: 4.95, gap: 2.5 }} />,
    },
    {
      name: "One island on a phone",
      width: 390,
      height: 420,
      node: <Land files={ATLAS_LAND.filter((f) => f.folder === "router")} height={420} />,
    },
    {
      name: "Nothing",
      width: 480,
      height: 240,
      node: <Land files={[]} height={240} />,
    },
    {
      name: "One under the pointer",
      width: 480,
      height: 380,
      node: <Land files={ATLAS_LAND} height={380} active={120} rise={30} />,
    },
  ],
};

export default gallery;
