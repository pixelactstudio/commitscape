import { useEffect, useMemo, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Search, Swords } from "lucide-react";
import { Face } from "@commitscape/ui/components/Face";
import { CommandMenu, CommandMenuGroup, CommandMenuRow } from "@commitscape/ui/sheet";
import type { SiteHit, SiteSearch } from "@commitscape/ui/shell";

/** The Site-wide search outside a Report: the signed-in person's repositories, people and repositories on GitHub, recent visits, and a Versus with whoever is typed. */
export function SearchPalette({
  isOpen,
  onOpenChange,
  source,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  source: SiteSearch;
}) {
  const local = useRouterState({ select: (s) => /^\/(gh|s)\//.test(s.location.pathname) });
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ asked: string | null; items: SiteHit[] }>({
    asked: null,
    items: [],
  });
  const ticket = useRef(0);
  const asked = query.trim();
  const items = result.items;
  const loading = result.asked !== asked;

  const change = (open: boolean) => {
    if (!open) setQuery("");
    onOpenChange(open);
  };

  useEffect(() => {
    if (local) return;
    const down = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        onOpenChange(true);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [onOpenChange, local]);

  useEffect(() => {
    if (!isOpen) return;
    const mine = ++ticket.current;
    void Promise.resolve(asked ? source.search(asked) : source.bootstrap())
      .catch(() => [] as SiteHit[])
      .then((list) => mine === ticket.current && setResult({ asked, items: list }));
  }, [source, asked, isOpen]);

  const groups = useMemo(() => {
    const by = new Map<string, SiteHit[]>();
    for (const i of items) by.set(i.group, [...(by.get(i.group) ?? []), i]);
    return [...by.entries()].map(([group, rows]) => ({ group, rows: rows.slice(0, 6) }));
  }, [items]);

  return (
    <CommandMenu
      open={isOpen}
      onOpenChange={change}
      title="Search repositories and people"
      placeholder="A repository, a person, or owner/repo"
      scope="on GitHub"
      query={query}
      onQueryChange={setQuery}
      onAction={(id) => {
        const to = items.find((i) => i.id === id)?.href;
        change(false);
        if (to) source.open(to);
      }}
      loading={loading && items.length === 0}
      empty={
        asked
          ? "Nothing by that name. Try a GitHub username, or owner/repo."
          : "Type a repository, a GitHub username, or owner/repo."
      }
    >
      {groups.map(({ group, rows }) => (
        <CommandMenuGroup key={group} label={group}>
          {rows.map((i) => (
            <HitRow key={i.id} hit={i} />
          ))}
        </CommandMenuGroup>
      ))}
    </CommandMenu>
  );
}

function HitRow({ hit }: { hit: SiteHit }) {
  const repo = hit.kind === "repo";
  const [owner, name] = hit.label.split("/");
  const lead =
    hit.kind === "versus" || !hit.face ? undefined : (
      <Face
        login={hit.face}
        name={hit.face}
        size={20}
        shape={repo ? "rounded" : "circle"}
        decorative
      />
    );
  return (
    <CommandMenuRow
      value={hit.id}
      lead={lead}
      icon={hit.kind === "versus" ? Swords : Search}
      name={
        repo && name ? (
          <>
            <span className="font-normal text-ink-3">{owner} / </span>
            {name}
          </>
        ) : (
          hit.label
        )
      }
      meta={hit.hint}
    />
  );
}
