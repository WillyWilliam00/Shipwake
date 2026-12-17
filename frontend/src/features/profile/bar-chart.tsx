import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

/**
 * One series of counts as bars, in the single data colour (`--viz-1`), with the value at the end of each bar.
 * `horizontal`: one row per item (names on the left), for rankings; else columns over time. Charts are drawn for
 * sighted readers: the page always shows the same data as text or a table next to them.
 */
export function CountBars({
  data,
  label,
  horizontal = false,
  className,
}: {
  data: { name: string; value: number }[];
  /** What is counted, for the tooltip. */
  label: string;
  horizontal?: boolean;
  className?: string;
}) {
  const config = { value: { label, color: "var(--viz-1)" } } satisfies ChartConfig;
  return (
    // overflow-hidden: Recharts keeps its old pixel width until its resize observer fires; never let it widen the page
    <ChartContainer config={config} aria-hidden className={cn("aspect-auto w-full min-w-0 overflow-hidden", className)}>
      <BarChart
        accessibilityLayer={false}
        data={data}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={horizontal ? { left: 0, right: 28, top: 0, bottom: 0 } : { left: 0, right: 0, top: 20, bottom: 0 }}
      >
        {horizontal ? (
          <>
            <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={130} />
            <XAxis type="number" dataKey="value" hide allowDecimals={false} />
          </>
        ) : (
          <>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
            <YAxis hide allowDecimals={false} />
          </>
        )}
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar dataKey="value" fill="var(--color-value)" radius={4} maxBarSize={horizontal ? 18 : 28}>
          <LabelList
            dataKey="value"
            position={horizontal ? "right" : "top"}
            className="fill-foreground"
            fontSize={12}
            formatter={(v: unknown) => (typeof v === "number" && v > 0 ? String(v) : "")}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
