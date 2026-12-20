import type { GitTree, OwnerShare, Risk } from "@commitscape/data";
import { nodesOf, type TreeNode } from "../git/tree";

export const bare = (path: string) => {
  let end = path.length;
  while (end > 0 && path[end - 1] === "/") end--;
  return path.slice(0, end);
};

export type Entry = {
  path: string;
  name: string;
  dir: boolean;
  lines: number;
  commits: number;
  last: number;
  owner: { person: { name: string; login: string | null }; share: number | null } | null;
  gone: boolean;
  hot: boolean;
  island: boolean;
};

/** The node of a folder in the tree, as the tree folds it, or null when the tree has none. */
function nodeAt(root: TreeNode, folder: string): TreeNode | null {
  if (folder === "") return root;
  let node = root;
  for (;;) {
    if (node.path === folder) return node;
    const next = node.children.find((c) => c.dir && folder.startsWith(c.path));
    if (!next) return null;
    node = next;
  }
}

/** The folders and files right inside a folder, as the Code screen's folder view lists them: code lines, commits, the last change and the main owner of each, and whether it holds a Hotspot or is a Knowledge Island. */
export function entriesOf(
  tree: GitTree,
  folder: string,
  hot: ReadonlyMap<string, number>,
  risk: Risk | undefined,
): Entry[] {
  const node = nodeAt(nodesOf(tree.paths), folder);
  if (!node) return [];
  const dirs = new Map(tree.dirs.map((d) => [bare(d.path), d]));
  const held = new Map((risk?.folders ?? []).map((f) => [bare(f.folder), f.owners]));
  const islands = new Set((risk?.islands ?? []).map((i) => bare(i.folder)));
  const hotPaths = [...hot.keys()];
  return node.children.map((c) => {
    let lines = 0;
    for (let i = c.lo; i < c.hi; i++) lines += tree.lines[i] ?? 0;
    const dir = c.dir ? dirs.get(bare(c.path)) : undefined;
    const owners = held.get(bare(c.path));
    const top: OwnerShare | undefined = owners?.[0];
    const index = c.dir ? dir?.owners[0] : tree.owners[c.lo]?.[0];
    const someone = index === undefined ? undefined : tree.people[index];
    return {
      path: c.path,
      name: c.name,
      dir: c.dir,
      lines,
      commits: c.dir ? (dir?.commits ?? 0) : (tree.churn[c.lo] ?? 0),
      last: c.dir ? (dir?.last ?? 0) : (tree.last[c.lo] ?? 0),
      owner: top
        ? { person: top.person, share: top.share }
        : someone
          ? { person: someone, share: null }
          : null,
      gone: top?.state === "gone",
      hot: c.dir ? hotPaths.some((p) => p.startsWith(c.path)) : hot.has(c.path),
      island: c.dir && islands.has(bare(c.path)),
    };
  });
}
