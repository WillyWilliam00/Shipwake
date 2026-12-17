import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { techQuery } from "@/features/tech/queries";
import { TechDetail } from "@/features/tech/tech-detail";

export const Route = createFileRoute("/tech/$id")({
  validateSearch: z.object({ year: z.number().int().optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ year: search.year }),
  loader: ({ context, params, deps }) =>
    void context.queryClient.prefetchQuery(techQuery(Number(params.id), deps.year)),
  component: function Technology() {
    const { id } = Route.useParams();
    const { year } = Route.useSearch();
    return <TechDetail id={Number(id)} year={year} />;
  },
});
