import { healthSchema } from "@devlog/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const healthQuery = queryOptions({
  queryKey: ["health"],
  queryFn: async () => {
    const res = await api.health.$get();
    if (!res.ok) throw new Error(`health check failed (${res.status})`);
    return healthSchema.parse(await res.json());
  },
});

export const useHealth = () => useQuery(healthQuery);
