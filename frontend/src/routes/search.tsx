import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SearchPage } from "@/features/search/search-page";

export const Route = createFileRoute("/search")({
  validateSearch: z.object({ q: z.string().optional().catch(undefined) }),
  component: function Search() {
    const { q } = Route.useSearch();
    return <SearchPage q={q ?? ""} />;
  },
});
