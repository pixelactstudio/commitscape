import { useEffect } from "react";
import type { SearchKind } from "@commitscape/data";
import { HOME } from "#/lib/access";

export type Visit = { kind: "person" | "repo"; id: string };

const KEY = "commitscape:recent";

/** The people and repositories this browser opened last, newest first. */
export function recent(): Visit[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list)
      ? (list as Visit[]).filter(
          (v) => (v.kind === "person" || v.kind === "repo") && typeof v.id === "string",
        )
      : [];
  } catch {
    return [];
  }
}

const NAME = /^(?!\.{1,2}$)[\w.-]+$/;

/** Where "Start with: Last visit" opens: the Profile or repository this browser opened last, else Home. */
export function lastVisit(): string {
  const [last] = recent();
  const parts = last?.id.split("/") ?? [];
  if (parts.length !== (last?.kind === "repo" ? 2 : 1) || !parts.every((p) => NAME.test(p)))
    return HOME;
  return `${last!.kind === "repo" ? "/gh" : "/u"}/${parts.join("/")}`;
}

/** Remembers a visit to a Profile or repository for the search box. */
export function useRemember(visit: Visit | null) {
  const kind = visit?.kind;
  const id = visit?.id;
  useEffect(() => {
    if (!kind || !id) return;
    try {
      const next = [
        { kind, id },
        ...recent().filter((v) => v.id.toLowerCase() !== id.toLowerCase()),
      ].slice(0, 8);
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      return;
    }
  }, [kind, id]);
}

export type PageVisit = { kind: SearchKind; href: string; title: string; repo: string };

const PAGES = "commitscape:recent-pages";
const PAGES_KEPT = 12;

/** The pull requests, files, people and other pages inside repositories this browser opened last, newest first. */
export function recentPages(): PageVisit[] {
  try {
    const list = JSON.parse(localStorage.getItem(PAGES) ?? "[]") as unknown;
    return Array.isArray(list)
      ? (list as PageVisit[]).filter(
          (v) =>
            typeof v?.href === "string" &&
            v.href.startsWith("/") &&
            !v.href.startsWith("//") &&
            typeof v.title === "string" &&
            typeof v.kind === "string" &&
            typeof v.repo === "string",
        )
      : [];
  } catch {
    return [];
  }
}

/** Puts a page inside a repository first among those opened last. */
export function rememberPage({ kind, href, title, repo }: PageVisit) {
  try {
    const next = [{ kind, href, title, repo }, ...recentPages().filter((v) => v.href !== href)];
    localStorage.setItem(PAGES, JSON.stringify(next.slice(0, PAGES_KEPT)));
  } catch {
    return;
  }
}

/** Forgets every visit this browser remembers, for whoever signs in next. */
export function forgetRecent(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(PAGES);
  } catch {
    return;
  }
}

/** Remembers a page inside a repository for the search box. */
export function useRememberPage(visit: PageVisit | null) {
  const { kind, href, title, repo } = visit ?? {};
  useEffect(() => {
    if (kind && href && title && repo) rememberPage({ kind, href, title, repo });
  }, [kind, href, title, repo]);
}
