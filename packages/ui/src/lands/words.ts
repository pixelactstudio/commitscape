import type { SceneLand } from "./LandScene";

const LONGEST = 32;

/** What a file is told as beside the pointer: its name, the end of the folder it lies in, and more. */
export function pathWords(
  path: string,
  more: readonly string[],
): { title: string; lines: string[] } {
  const cut = path.lastIndexOf("/");
  if (cut < 0) return { title: path, lines: [...more] };
  const parts = path.slice(0, cut).split("/");
  let folder = parts.pop() ?? "";
  while (parts.length && parts[parts.length - 1]!.length + folder.length < LONGEST)
    folder = `${parts.pop()}/${folder}`;
  return {
    title: path.slice(cut + 1),
    lines: [`in ${parts.length ? "…/" : ""}${folder}`, ...more],
  };
}

type Ground = {
  folders: readonly { path: string; name: string }[];
  columns: readonly { folder: number; part: string; lines: number }[];
};

/** The islands and columns of a repository's folders, with room under each for its name and some more letters. */
export const landOfGround = (ground: Ground, letters: number): SceneLand => ({
  islands: ground.folders.map((f) => ({
    id: f.path || "/",
    letters: f.name.length + letters,
  })),
  columns: ground.columns.map((c) => ({ island: c.folder, part: c.part, lines: c.lines })),
});
