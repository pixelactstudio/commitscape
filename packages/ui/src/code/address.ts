import { screenRoute, type Route } from "../route";

/** Where the Files pages open a file or folder: `path` at HEAD (a folder ends in "/", "" or "/" is the top), and a line to show. */
export function codeLink(route: Route, path: string, line?: number): Route {
  return { ...screenRoute(route, "code"), code: path === "" ? "/" : path, line, end: undefined };
}

/** The path the address shows, as the tree names it: "" for the top of the repository. */
export const codePath = (route: Pick<Route, "code">): string =>
  route.code === undefined || route.code === "/" ? "" : route.code.replace(/^\/+/, "");

export const isFolderPath = (path: string): boolean => path === "" || path.endsWith("/");

export const nameOf = (path: string): string => {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
};

const parentOf = (path: string): string => {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const cut = trimmed.lastIndexOf("/");
  return cut < 0 ? "" : trimmed.slice(0, cut + 1);
};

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

