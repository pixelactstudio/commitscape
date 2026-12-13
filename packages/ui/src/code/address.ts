import { screenRoute, type Route } from "../route";

/** Where the Code screen opens a file or folder: `path` at HEAD (a folder ends in "/", "" or "/" is the top), and a line to show. */
export function codeLink(route: Route, path: string, line?: number): Route {
  return { ...screenRoute(route, "code"), code: path === "" ? "/" : path, line };
}

/** The path the Code screen shows, as the tree names it: "" for the top of the repository. */
export const codePath = (route: Pick<Route, "code">): string =>
  route.code === undefined || route.code === "/" ? "" : route.code.replace(/^\/+/, "");

export const isFolderPath = (path: string): boolean => path === "" || path.endsWith("/");

export const nameOf = (path: string): string => {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
};

export const parentOf = (path: string): string => {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const cut = trimmed.lastIndexOf("/");
  return cut < 0 ? "" : trimmed.slice(0, cut + 1);
};

/** Each folder above a path and the path itself, as the breadcrumb shows them. */
export function crumbsOf(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, i) => ({
    name,
    path: `${parts.slice(0, i + 1).join("/")}${i === parts.length - 1 && !isFolderPath(path) ? "" : "/"}`,
  }));
}

const decoded = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

const RELATIVE = /^(?![a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** A link in a file's text, made a path in the repository when it is relative, else null: `../docs/a.md#x` read from `src/README.md` is `docs/a.md`. */
export function repoPathOf(from: string, href: string): string | null {
  if (!RELATIVE.test(href)) return null;
  const clean = href.split(/[?#]/)[0] ?? "";
  if (clean === "") return null;
  const start = clean.startsWith("/") ? [] : parentOf(from).split("/").filter(Boolean);
  const parts = [...start];
  for (const part of clean.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(decoded(part));
  }
  return `${parts.join("/")}${clean.endsWith("/") && parts.length > 0 ? "/" : ""}`;
}

const README = /^readme(\.(md|markdown|mdx|txt|rst))?$/i;

/** The file the Code screen opens on at the top of the repository: its read-me, else its first Hotspot, else its first file. */
export function openingFile(paths: readonly string[], hotspots: readonly string[]): string | null {
  return paths.find((p) => !p.includes("/") && README.test(p)) ?? hotspots[0] ?? paths[0] ?? null;
}

/** The file the Code screen shows for a folder: the folder's read-me, else its first file, else the first file anywhere inside it. */
export function folderFile(paths: readonly string[], folder: string): string | null {
  const base = folder.endsWith("/") ? folder : `${folder}/`;
  const inside = paths.filter((p) => p.startsWith(base));
  const here = inside.filter((p) => !p.slice(base.length).includes("/"));
  return here.find((p) => README.test(p.slice(base.length))) ?? here[0] ?? inside[0] ?? null;
}
