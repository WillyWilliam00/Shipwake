import type { TechRef } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { t } from "@/lib/i18n";

/** Technologies as links to their pages. */
export function TechChips({ techs }: { techs: Pick<TechRef, "id" | "name">[] }) {
  if (!techs.length) return null;
  return (
    <ul aria-label={t("task.technologies")} className="flex flex-wrap gap-1.5">
      {techs.map((x) => (
        <li key={x.id}>
          <Badge variant="secondary" asChild>
            <Link to="/tech/$id" params={{ id: String(x.id) }}>
              {x.name}
            </Link>
          </Badge>
        </li>
      ))}
    </ul>
  );
}
