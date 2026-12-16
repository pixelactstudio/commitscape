import { useMutation, useQueryClient } from "@tanstack/react-query";
import { setPinned } from "#/functions/dashboard";
import { dashboardQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

export const PIN_LIMIT = 6;

/** Pins a repository to the panel or unpins it, showing the change at once and taking it back if the Site refuses. */
export function usePin() {
  const client = useQueryClient();
  const toast = useToast();
  const key = dashboardQuery().queryKey;
  return useMutation({
    mutationFn: (v: { owner: string; name: string; pinned: boolean }) =>
      setPinned({ data: { owner: v.owner, repo: v.name, pinned: v.pinned } }),
    onMutate: async ({ owner, name, pinned }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData(key);
      const id = `${owner}/${name}`.toLowerCase();
      client.setQueryData(key, (d) =>
        d
          ? {
              ...d,
              repositories: d.repositories.map((r) => (r.id === id ? { ...r, pinned } : r)),
            }
          : d,
      );
      return { before };
    },
    onError: (e, _, ctx) => {
      if (ctx?.before) client.setQueryData(key, ctx.before);
      toast(e instanceof Error ? e.message : "The pin could not be saved.", "error");
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}
