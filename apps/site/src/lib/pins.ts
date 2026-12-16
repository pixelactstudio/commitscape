import { useMutation, useQueryClient } from "@tanstack/react-query";
import { pinRepository } from "#/functions/dashboard";
import { dashboardQuery } from "#/lib/queries";
import { useToast } from "#/lib/toast";

export const PIN_LIMIT = 6;

/** Pins a repository to the panel or unpins it, showing the change at once and taking it back if the Site refuses. */
export function usePin() {
  const client = useQueryClient();
  const toast = useToast();
  const key = dashboardQuery().queryKey;
  return useMutation({
    mutationFn: (v: { repo: string; pinned: boolean }) => pinRepository({ data: v }),
    onMutate: async ({ repo, pinned }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData(key);
      const id = repo.toLowerCase();
      client.setQueryData(key, (d) =>
        d
          ? {
              ...d,
              pins: pinned
                ? [...d.pins.filter((p) => p !== id), id]
                : d.pins.filter((p) => p !== id),
            }
          : d,
      );
      return { before };
    },
    onError: (e, _, ctx) => {
      if (ctx?.before) client.setQueryData(key, ctx.before);
      toast(e instanceof Error ? e.message : "The pin could not be saved.", "error");
    },
    onSuccess: (pins) => client.setQueryData(key, (d) => (d ? { ...d, pins } : d)),
  });
}
