import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { rangeOf, profileSearchDefaults, profileSearchSchema } from "@/features/profile/period";
import { ProfilePage } from "@/features/profile/profile-page";
import { profileQuery } from "@/features/profile/queries";

export const Route = createFileRoute("/profile")({
  validateSearch: profileSearchSchema,
  search: { middlewares: [stripSearchParams(profileSearchDefaults)] },
  loaderDeps: ({ search }) => ({ period: search.period, from: search.from, to: search.to }),
  loader: ({ context, deps }) => void context.queryClient.prefetchQuery(profileQuery(rangeOf(deps))),
  component: function Profile() {
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <ProfilePage
        search={search}
        onChange={(next) => void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })}
      />
    );
  },
});
