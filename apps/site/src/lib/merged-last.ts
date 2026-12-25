import { queryOptions } from "@tanstack/react-query";
import { getMergedLast } from "#/functions/merged-last";

export const mergedLastQuery = (login: string) =>
  queryOptions({
    queryKey: ["merged-last", login.toLowerCase()],
    queryFn: () => getMergedLast({ data: { login } }),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchInterval: (q) =>
      !q.state.error && q.state.data?.reading && q.state.dataUpdateCount < 4 ? 1500 : false,
  });
