import { fmtDate } from "@/lib/format";

/** A date as <time>, in the reader's locale. */
export function Time({ iso }: { iso: string | null | undefined }) {
  return iso ? <time dateTime={iso}>{fmtDate(iso)}</time> : null;
}
