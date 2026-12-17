// The period of the profile, as the URL keeps it: a preset counted back from today, or a custom range.
import { z } from "zod";

export const PRESETS = ["30d", "3m", "12m", "all"] as const;
export type Preset = (typeof PRESETS)[number];

/** Days each preset covers, today included; all time has no start. */
const DAYS: Record<Preset, number | null> = { "30d": 30, "3m": 91, "12m": 365, all: null };

const day = z.iso.date();

/** The search params of the profile page: the period, the heatmap's metric and filters, the selected day. */
export const profileSearchSchema = z.object({
  period: z.enum(PRESETS).default("12m").catch("12m"),
  /** A custom range: set, it wins over `period`. */
  from: day.optional().catch(undefined),
  to: day.optional().catch(undefined),
  by: z.enum(["tasks", "sources"]).default("tasks").catch("tasks"),
  repo: z.string().min(1).optional().catch(undefined),
  tech: z.number().int().positive().optional().catch(undefined),
  day: day.optional().catch(undefined),
});
export type ProfileSearch = z.infer<typeof profileSearchSchema>;
export const profileSearchDefaults = { period: "12m", by: "tasks" } as const;

/** YYYY-MM-DD in UTC, like the dates the API counts by. */
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export const addDays = (iso: string, n: number) => isoDay(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400_000));

/** The days asked for: a custom range, or a preset ending today. No `from`: all time. */
export interface Range {
  from?: string | undefined;
  to: string;
}

export function rangeOf(search: Pick<ProfileSearch, "period" | "from" | "to">, today = new Date()): Range {
  const end = isoDay(today);
  if (search.from || search.to) {
    const to = search.to ?? end;
    // a range typed backwards is read the right way round
    return search.from && search.from > to ? { from: to, to: search.from } : { from: search.from, to };
  }
  const days = DAYS[search.period];
  return { from: days ? addDays(end, 1 - days) : undefined, to: end };
}
