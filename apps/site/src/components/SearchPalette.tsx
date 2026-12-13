import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRouteContext, useRouterState } from "@tanstack/react-router";
import { Search, Swords } from "lucide-react";
import { Face } from "@commitscape/ui/components/Face";
import { CommandMenu, CommandMenuGroup, CommandMenuRow } from "@commitscape/ui/sheet";
import { useLookupSource, type Item } from "#/lib/lookup";

/** The Site-wide search: people and repositories, recent visits, and a Versus with whoever is typed. */
export function SearchPalette({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { user } = useRouteContext({ from: "__root__" });
  const source = useLookupSource(user?.login ?? null);
  const local = useRouterState({ select: (s) => /^\/(gh|s)\//.test(s.location.pathname) });
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ asked: string | null; items: Item[] }>({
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
      .catch(() => [] as Item[])
      .then((list) => mine === ticket.current && setResult({ asked, items: list }));
  }, [source, asked, isOpen]);

  const groups = useMemo(() => {
    const by = new Map<string, Item[]>();
    for (const i of items) {
      const g = i.auxiliaryData?.group ?? "Results";
      by.set(g, [...(by.get(g) ?? []), i]);
    }
    return [...by.entries()].map(([group, rows]) => ({ group, rows: rows.slice(0, 6) }));
  }, [items]);

  return (
    <CommandMenu
      open={isOpen}
      onOpenChange={change}
      title="Search people and repositories"
      placeholder="A person, or owner/repo"
      scope="on GitHub"
      query={query}
      onQueryChange={setQuery}
      onAction={(id) => {
        const to = items.find((i) => i.id === id)?.auxiliaryData?.to;
        change(false);
        if (to) void navigate({ to: to as "/" });
      }}
      loading={loading && items.length === 0}
      empty={
        asked
          ? "Nobody by that name. Try a GitHub username, or owner/repo."
          : "Type a GitHub username, or owner/repo."
      }
    >
      {groups.map(({ group, rows }) => (
        <CommandMenuGroup key={group} label={group}>
          {rows.map((i) => (
            <LookupItem key={i.id} item={i} />
          ))}
        </CommandMenuGroup>
      ))}
    </CommandMenu>
  );
}

function LookupItem({ item }: { item: Item }) {
  const a = item.auxiliaryData;
  const repo = a?.icon === "repo";
  const lead =
    a?.icon === "versus" ? undefined : a?.face ? (
      <Face login={a.face} name={a.face} size={20} shape={repo ? "rounded" : "circle"} decorative />
    ) : undefined;
  const label = repo ? (
    <>
      <span className="font-normal text-ink-3">{item.label.split("/")[0]} / </span>
      {item.label.split("/")[1]}
    </>
  ) : (
    item.label
  );
  return (
    <CommandMenuRow
      value={item.id}
      lead={lead}
      icon={a?.icon === "versus" ? Swords : Search}
      name={label}
      meta={a?.hint}
    />
  );
}
