import { meSchema, updateInfoSchema } from "@shipwake/shared";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { api, read } from "@/lib/api";

/** Who is calling (owner or reader), the version and the totals. Loaded by the root route before any page. */
export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => read(api.me.$get(), meSchema),
});

export const useMe = () => useSuspenseQuery(meQuery).data;

/** True for the owner: readers never see write actions. */
export const useIsOwner = () => useMe().role === "owner";

/** A newer release (owner only; none in demo mode, in development builds or with update_check = false). */
export function useUpdateInfo(enabled: boolean) {
  return useQuery({
    queryKey: ["update"],
    queryFn: () => read(api.update.$get(), updateInfoSchema),
    enabled,
    staleTime: 60 * 60_000,
    retry: false,
  });
}
