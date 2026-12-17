import { useQuery } from "@tanstack/react-query";
import { FolderGit2Icon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { reposQuery, useDecideRepo } from "./queries";

/**
 * Owner: repositories awaiting approval, each with Keep and Exclude. Nothing when none waits. `asHeading` makes the
 * title a heading (inside a page); on top of every page it is not, so the page's outline stays its own.
 */
export function RepoApprovals({ asHeading = false }: { asHeading?: boolean }) {
  const { data } = useQuery(reposQuery);
  const decide = useDecideRepo();
  const pending = data?.repos.filter((r) => r.state === "pending-approval") ?? [];
  if (!pending.length) return null;
  return (
    <Alert>
      <FolderGit2Icon />
      <AlertTitle>{asHeading ? <h3>{t("repos.awaiting")}</h3> : t("repos.awaiting")}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <p>{t("repos.lead")}</p>
        <ul className="flex w-full flex-col gap-2">
          {pending.map((r) => (
            <li key={r.name} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <code className="font-mono break-all text-foreground">{r.name}</code>{" "}
                <span>{t("repos.counts", { prs: r.prs, commits: r.commits })}</span>
              </span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => decide.mutate({ name: r.name, action: "approve" })}
                  aria-label={t("repos.keep.label", { name: r.name })}
                >
                  {t("repos.keep")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => decide.mutate({ name: r.name, action: "exclude" })}
                  aria-label={t("repos.exclude.label", { name: r.name })}
                >
                  {t("repos.exclude")}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
