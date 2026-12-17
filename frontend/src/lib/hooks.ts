import { useEffect, useState } from "react";

/** `value`, once it stopped changing for `ms` milliseconds (live search as you type). */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Sets the document title for the page: "Title · Shipwake". */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Shipwake` : "Shipwake";
  }, [title]);
}
