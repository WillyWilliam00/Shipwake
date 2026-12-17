import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";

/** A change applied to every cached query under `key` before the server answers. */
interface Patch {
  key: QueryKey;
  update: (old: unknown) => unknown;
}

/** A typed Patch; queries not loaded yet are left alone. */
export function patch<T>(key: QueryKey, update: (old: T) => T): Patch {
  return { key, update: (old) => (old === undefined ? old : update(old as T)) };
}

interface Snapshot {
  snapshots: [QueryKey, unknown][];
}

/**
 * onMutate / onError for an optimistic mutation: apply `patches` at once, and on error put the cached data back and
 * say why in a toast.
 */
export function optimistic<V>(client: QueryClient, patches: (vars: V) => Patch[]) {
  return {
    onMutate: async (vars: V): Promise<Snapshot> => {
      const list = patches(vars);
      await Promise.all(list.map((p) => client.cancelQueries({ queryKey: p.key })));
      const snapshots = list.flatMap((p) => client.getQueriesData({ queryKey: p.key }));
      for (const p of list) client.setQueriesData({ queryKey: p.key }, p.update);
      return { snapshots };
    },
    onError: (error: Error, _vars: V, context: Snapshot | undefined) => {
      for (const [key, data] of context?.snapshots ?? []) client.setQueryData(key, data);
      toast.error(error.message);
    },
  };
}

/** Refetch every query under these key roots ("tasks", "tech", "search", …). */
export const invalidate = (client: QueryClient, roots: string[]) =>
  Promise.all(roots.map((root) => client.invalidateQueries({ queryKey: [root] })));
