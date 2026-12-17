import type { TaskRef, TaskSource } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { t } from "@/lib/i18n";

type Source = Pick<TaskSource, "kind" | "repo" | "ref"> & { url: string | null };

/** "acme/shop#12" for a PR, "acme/shop@1a2b3c4" for a commit. */
const sourceLabel = (s: Source) => (s.kind === "pr" ? `${s.repo}#${s.ref}` : `${s.repo}@${s.ref.slice(0, 7)}`);

/** A PR or commit, linked to GitHub when its address is known. */
export function SourceLink({ source }: { source: Source }) {
  return source.url ? (
    <a href={source.url} rel="noreferrer" className="font-mono break-all underline underline-offset-4">
      {sourceLabel(source)}
    </a>
  ) : (
    <span className="font-mono break-all">{sourceLabel(source)}</span>
  );
}

/** The other tasks recorded from the same PR or commit (a PR closing several tickets). */
export function AlsoIn({ tasks }: { tasks: Pick<TaskRef, "id" | "ticket" | "title">[] }) {
  if (!tasks.length) return null;
  return (
    <span className="text-muted-foreground">
      {t("task.source.also")}{" "}
      {tasks.map((o, i) => (
        <span key={o.id}>
          {i > 0 && ", "}
          <Link to="/task/$id" params={{ id: String(o.id) }} className="underline underline-offset-4">
            {o.ticket ?? o.title}
          </Link>
        </span>
      ))}
    </span>
  );
}
