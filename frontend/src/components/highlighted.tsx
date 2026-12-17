/** A search snippet: matches come wrapped in \u0002 … \u0003 and become <mark>; the rest stays text (never HTML). */
export function Highlighted({ snippet }: { snippet: string }) {
  return (
    <>
      {snippet
        .replaceAll("\u0003", "\u0002")
        .split("\u0002")
        .map((part, i) =>
          i % 2 ? (
            <mark key={i} className="rounded-sm bg-primary/15 px-0.5 text-foreground">
              {part}
            </mark>
          ) : (
            part
          ),
        )}
    </>
  );
}
