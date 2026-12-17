import { KINDS } from "@shipwake/shared";
import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { z } from "zod";
import { techListQuery } from "@/features/tech/queries";
import { TechList } from "@/features/tech/tech-list";
import { SORT_COLUMNS } from "@/features/tech/view";

const defaults = { sort: "tasks", desc: true } as const;

export const Route = createFileRoute("/tech/")({
  validateSearch: z.object({
    sort: z.enum(SORT_COLUMNS).default(defaults.sort).catch(defaults.sort),
    desc: z.boolean().default(defaults.desc).catch(defaults.desc),
    kind: z.enum(KINDS).optional().catch(undefined),
    name: z.string().optional().catch(undefined),
  }),
  search: { middlewares: [stripSearchParams(defaults)] },
  loader: ({ context }) => void context.queryClient.prefetchQuery(techListQuery),
  component: function Technologies() {
    const view = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <TechList
        view={view}
        onChange={(next) => void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })}
      />
    );
  },
});
