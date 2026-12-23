import { useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNotify } from "@commitscape/ui/ds";
import { setPinned } from "#/functions/dashboard";
import { dashboardQuery, myRepositoriesQuery } from "#/lib/queries";

export const PIN_LIMIT = 6;

export type Pin = { owner: string; name: string; pinned: boolean };

let wanted: Pin | null = null;
const heard = new Set<() => void>();

const want = (next: Pin | null) => {
  wanted = next;
  for (const tell of heard) tell();
};

const listen = (tell: () => void) => {
  heard.add(tell);
  return () => heard.delete(tell);
};

/** The repository somebody asked to pin when six were pinned already, and how to let it go. */
export function useWantedPin(): [Pin | null, () => void] {
  const pin = useSyncExternalStore(
    listen,
    () => wanted,
    () => null,
  );
  return [pin, () => want(null)];
}

/** Pins a repository or unpins it, showing the change at once and taking it back if the Site refuses; a seventh asks which of the six makes room, and an unpin can be undone. */
export function usePin() {
  const client = useQueryClient();
  const notify = useNotify();
  const panel = dashboardQuery().queryKey;
  const list = myRepositoriesQuery().queryKey;
  const mutation = useMutation({
    mutationFn: (v: Pin) =>
      setPinned({ data: { owner: v.owner, repo: v.name, pinned: v.pinned } }),
    onMutate: async ({ owner, name, pinned }) => {
      await Promise.all([
        client.cancelQueries({ queryKey: panel }),
        client.cancelQueries({ queryKey: list }),
      ]);
      const before = { panel: client.getQueryData(panel), list: client.getQueryData(list) };
      const id = `${owner}/${name}`.toLowerCase();
      const changed = <T extends { id: string; pinned: boolean }>(rows: T[]) =>
        rows.map((r) => (r.id === id ? { ...r, pinned } : r));
      client.setQueryData(panel, (d) => d && { ...d, repositories: changed(d.repositories) });
      client.setQueryData(list, (d) => d && { ...d, repositories: changed(d.repositories) });
      return before;
    },
    onError: (e, v, before) => {
      if (before?.panel) client.setQueryData(panel, before.panel);
      if (before?.list) client.setQueryData(list, before.list);
      notify({
        kind: "failed",
        text: e instanceof Error ? e.message : "The pin could not be saved.",
        action: { label: "Try again", onClick: () => mutation.mutate(v) },
      });
    },
    onSuccess: (_, v) =>
      notify({
        text: `${v.pinned ? "Pinned" : "Unpinned"} ${v.owner}/${v.name}`,
        action: { label: "Undo", onClick: () => mutation.mutate({ ...v, pinned: !v.pinned }) },
      }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: panel });
      void client.invalidateQueries({ queryKey: list });
    },
  });
  const full = () =>
    (client.getQueryData(panel)?.repositories.filter((r) => r.pinned).length ?? 0) >= PIN_LIMIT;
  return {
    ...mutation,
    mutate: (v: Pin) => (v.pinned && full() ? want(v) : mutation.mutate(v)),
  };
}
