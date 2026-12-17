import type { Trend } from "@shipwake/shared";
import { MinusIcon, SparklesIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { t } from "@/lib/i18n";

const ICONS = { new: SparklesIcon, growing: TrendingUpIcon, steady: MinusIcon, fading: TrendingDownIcon } as const;

/** A technology's trend as an icon and a word (never colour alone). */
export function TrendBadge({ trend }: { trend: Trend }) {
  const Icon = ICONS[trend];
  return (
    <Badge variant={trend === "fading" ? "outline" : "secondary"}>
      <Icon data-icon="inline-start" aria-hidden />
      {t(`profile.trend.${trend}`)}
    </Badge>
  );
}
