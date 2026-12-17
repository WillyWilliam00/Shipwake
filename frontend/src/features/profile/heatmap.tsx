import { useId, useState, type KeyboardEvent } from "react";
import { fmtDayLong, fmtMonth, fmtWeekday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { addDays } from "./period";

export type HeatmapMetric = "tasks" | "sources";

const LEVELS = ["bg-muted", "bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4"] as const;

/** 0 for no work, else 1 to 4 by quarters of the busiest day. */
const levelOf = (count: number, max: number) => (count ? Math.min(4, Math.max(1, Math.ceil((count / max) * 4))) : 0);

/** Monday of the week of `iso` (ISO weeks, as the rest of Shipwake). */
const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

/** "Tuesday 12 March 2026: 3 tasks". */
const cellLabel = (date: string, count: number, by: HeatmapMetric) =>
  t(by === "tasks" ? "heatmap.cell.tasks" : "heatmap.cell.sources", { date: fmtDayLong(date), count });

/**
 * One cell per day from `from` to `to`, a column per week (Monday first) like a contribution graph. A grid of buttons:
 * one tab stop, arrow keys move by day (up, down) and by week (left, right), Home and End go to the first and last day;
 * each cell says its date and count, so the colour is never the only signal. Selecting a day calls `onSelect`.
 */
export function Heatmap({
  from,
  to,
  days,
  max,
  by,
  selected,
  onSelect,
  label,
}: {
  from: string;
  to: string;
  days: { date: string; count: number }[];
  max: number;
  by: HeatmapMetric;
  selected?: string | undefined;
  onSelect: (date: string) => void;
  label: string;
}) {
  const id = useId();
  const counts = new Map(days.map((d) => [d.date, d.count]));
  const lastWithWork = days.at(-1)?.date;
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const [pointed, setPointed] = useState<string | undefined>(undefined);
  const inRange = (d: string) => d >= from && d <= to;
  const active = [focused, selected, lastWithWork, to].find((d): d is string => !!d && inRange(d)) ?? to;
  const shown = pointed ?? focused;

  const weeks: string[][] = [];
  for (let monday = mondayOf(from); monday <= to; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  }
  const cellId = (date: string) => `${id}-${date}`;

  const move = (event: KeyboardEvent, date: string) => {
    const step: Record<string, number | "first" | "last"> = {
      ArrowUp: -1,
      ArrowDown: 1,
      ArrowLeft: -7,
      ArrowRight: 7,
      Home: "first",
      End: "last",
    };
    const by = step[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = by === "first" ? from : by === "last" ? to : addDays(date, by);
    if (!inRange(next)) return;
    setFocused(next);
    document.getElementById(cellId(next))?.focus();
  };

  return (
    <div className="flex flex-col gap-2">
      {/* the newest weeks are on the right: start scrolled there when the grid is wider than the screen */}
      <div
        className="overflow-x-auto pb-1"
        ref={(el) => {
          if (el) el.scrollLeft = el.scrollWidth;
        }}
      >
        <table role="grid" aria-label={label} className="border-separate border-spacing-[3px] text-xs">
          <thead aria-hidden>
            <tr>
              <td className="sticky left-0 z-10 bg-background" />
              {weeks.map((week, i) => {
                const first = week.find(inRange) ?? week[0];
                const newMonth = i === 0 || week.some((d) => d.endsWith("-01") && inRange(d));
                return (
                  <td key={week[0]} className="relative h-4 min-w-3 p-0">
                    {newMonth && (
                      <span className="absolute top-0 left-0 whitespace-nowrap text-muted-foreground">
                        {fmtMonth(week.find((d) => d.endsWith("-01")) ?? first)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
              <tr key={weekday}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-background pr-1 text-left font-normal whitespace-nowrap text-muted-foreground"
                >
                  {/* Mon, Wed and Fri are enough to read the grid; every row is named for screen readers */}
                  <span className={cn((weekday % 2 || weekday === 6) && "sr-only")}>
                    {fmtWeekday(weeks[0][weekday])}
                  </span>
                </th>
                {weeks.map((week) => {
                  const date = week[weekday];
                  if (!inRange(date)) return <td key={date} className="p-0" />;
                  const count = counts.get(date) ?? 0;
                  const isSelected = date === selected;
                  return (
                    <td key={date} className="p-0" aria-selected={isSelected}>
                      <button
                        type="button"
                        id={cellId(date)}
                        tabIndex={date === active ? 0 : -1}
                        aria-label={cellLabel(date, count, by)}
                        onClick={() => {
                          setFocused(date);
                          onSelect(date);
                        }}
                        onKeyDown={(e) => move(e, date)}
                        onFocus={() => setFocused(date)}
                        onPointerEnter={() => setPointed(date)}
                        onPointerLeave={() => setPointed(undefined)}
                        className={cn(
                          "block size-3 rounded-[3px] ring-1 ring-foreground/5 ring-inset focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                          LEVELS[levelOf(count, max)],
                          isSelected && "ring-2 ring-foreground",
                        )}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        {/* what the pointer or the focus is on, for sighted users (screen readers read the cell itself) */}
        <p aria-hidden className="min-h-4">
          {shown && cellLabel(shown, counts.get(shown) ?? 0, by)}
        </p>
        <div aria-hidden className="flex items-center gap-1">
          <span>{t("heatmap.less")}</span>
          {LEVELS.map((level) => (
            <span key={level} className={cn("size-3 rounded-[3px] ring-1 ring-foreground/5 ring-inset", level)} />
          ))}
          <span>{t("heatmap.more")}</span>
        </div>
      </div>
    </div>
  );
}
