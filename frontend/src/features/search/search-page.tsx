import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { useDebouncedValue, usePageTitle } from "@/lib/hooks";
import { t } from "@/lib/i18n";
import { searchQuery } from "./queries";
import { ResultCard } from "./result-card";

/** Live search as you type; the query is kept in the address (`?q=`) so results can be shared and reloaded. */
export function SearchPage({ q }: { q: string }) {
  usePageTitle(t("search.title"));
  const navigate = useNavigate({ from: "/search" });
  const [text, setText] = useState(q);
  // the box follows the address: Back and Forward (or a link to another query) put that query in it
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    setShownQ(q);
    if (q !== text.trim()) setText(q);
  }
  const typed = text.trim();
  const settled = useDebouncedValue(typed, 180);
  const { data, error, isFetching, isPending, refetch } = useQuery(searchQuery(settled));

  // a shareable address without one history entry per keystroke; only once the typing settled, so a query that
  // Back just put in the box is not overwritten by the one typed before
  useEffect(() => {
    if (settled === typed && settled !== q) void navigate({ search: settled ? { q: settled } : {}, replace: true });
  }, [settled, typed, q, navigate]);

  const count = data?.results.length ?? 0;
  const message = !settled || !data ? "" : count ? t("search.count", { count, q: data.query }) : "";

  return (
    <>
      <h1 className="sr-only">{t("search.title")}</h1>
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="q" className="sr-only">
          {t("search.label")}
        </label>
        <InputGroup className="h-11">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            id="q"
            type="search"
            // the page exists to search: start typing at once
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("search.placeholder")}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            aria-describedby="search-hint"
          />
        </InputGroup>
      </form>
      <p id="search-hint" className="text-sm text-muted-foreground">
        {t("search.hint")}
      </p>
      <p role="status" aria-live="polite" className="text-sm font-medium">
        {message}
      </p>
      {settled && error && <QueryError error={error} retry={refetch} />}
      {settled && isPending && isFetching && <CardsSkeleton />}
      {settled && data && !count && (
        <EmptyState title={t("search.none", { q: data.query })}>{t("search.none.lead")}</EmptyState>
      )}
      {settled && count > 0 && (
        <div className="flex flex-col gap-3" aria-busy={isFetching}>
          {data?.results.map((r) => (
            <ResultCard key={`${r.type}-${r.id}`} result={r} />
          ))}
        </div>
      )}
    </>
  );
}
