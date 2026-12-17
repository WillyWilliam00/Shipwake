// Dates and durations in the reader's locale.
const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "12 Mar 2026"; a bare date (YYYY-MM-DD) is read at noon UTC so it never shifts a day. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.valueOf()) ? iso : dateFmt.format(d);
}

/** "45 s", "12 min", "2 h 5 min". */
export function fmtDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

const utc = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
const dayLongFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });
const monthYearFmt = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });

/** "Tuesday 12 March 2026" for a day (YYYY-MM-DD), as the API counts it (UTC). */
export const fmtDayLong = (iso: string) => dayLongFmt.format(utc(iso));
/** "Mar" for a day or a month (YYYY-MM). */
export const fmtMonth = (iso: string) => monthFmt.format(utc(iso.length === 7 ? `${iso}-01` : iso));
/** "Mar 2026" for a month (YYYY-MM). */
export const fmtMonthYear = (month: string) => monthYearFmt.format(utc(`${month}-01`));
/** "Mon" for a day. */
export const fmtWeekday = (iso: string) => weekdayFmt.format(utc(iso));
