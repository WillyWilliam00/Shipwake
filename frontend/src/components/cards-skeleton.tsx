import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/lib/i18n";

/** Placeholder cards while a list loads (announced once as "Loading…"). */
export function CardsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-foreground/10">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
}
