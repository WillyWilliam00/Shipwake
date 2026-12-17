import { useLocation } from "@tanstack/react-router";
import { RepoApprovals } from "@/features/repos/repo-approvals";
import { useIsOwner } from "@/features/session/use-me";

/**
 * Owner only, on every page: new repositories found by collect wait for a decision. Not on the Repositories step of
 * setup and settings, which shows the same list itself.
 */
export function OwnerNotice() {
  const owner = useIsOwner();
  const { pathname, search } = useLocation();
  const onReposStep = (pathname === "/setup" || pathname === "/settings") && (search as { step?: number }).step === 3;
  if (!owner || onReposStep) return null;
  return (
    <div className="mx-auto w-full max-w-4xl px-4 pt-4 sm:px-6">
      <RepoApprovals />
    </div>
  );
}
