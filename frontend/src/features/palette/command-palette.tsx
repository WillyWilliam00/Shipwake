import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BookOpenIcon,
  ChartColumnIcon,
  CpuIcon,
  DownloadIcon,
  HistoryIcon,
  ListChecksIcon,
  SearchIcon,
  SettingsIcon,
  SquareCheckIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { searchQuery } from "@/features/search/queries";
import { useIsOwner } from "@/features/session/use-me";
import { useStartCollect } from "@/features/setup/queries";
import { techListQuery } from "@/features/tech/queries";
import { useDebouncedValue } from "@/lib/hooks";
import { t } from "@/lib/i18n";

const LIMIT = 8;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Ctrl+K / ⌘K anywhere opens the palette (also from inside fields: it is the app's search shortcut). */
function useShortcut(toggle: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);
}

function Results({ text, go }: { text: string; go: (to: () => void) => void }) {
  const navigate = useNavigate();
  const q = useDebouncedValue(text.trim(), 150);
  const found = useQuery(searchQuery(q, LIMIT));
  const techs = useQuery({ ...techListQuery, enabled: q.length > 0 });
  if (!q) return null;
  const needle = q.toLowerCase();
  const tasks = found.data?.results.filter((r) => r.type === "task") ?? [];
  const learnings = found.data?.results.filter((r) => r.type === "learning" && r.task_id) ?? [];
  const matching = (techs.data?.technologies ?? [])
    .filter((x) => [x.name, ...x.aliases].some((n) => n.toLowerCase().includes(needle)))
    .slice(0, LIMIT);
  return (
    <>
      {found.isFetching && (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          {t("palette.searching")}
        </p>
      )}
      {matching.length > 0 && (
        <CommandGroup heading={t("palette.techs")}>
          {matching.map((x) => (
            <CommandItem
              key={`tech-${x.id}`}
              value={`tech-${x.id}`}
              onSelect={() => go(() => void navigate({ to: "/tech/$id", params: { id: String(x.id) } }))}
            >
              <CpuIcon />
              {x.name}
              <span className="ml-auto text-xs text-muted-foreground">{x.kind}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {tasks.length > 0 && (
        <CommandGroup heading={t("palette.tasks")}>
          {tasks.map((r) => (
            <CommandItem
              key={`task-${r.id}`}
              value={`task-${r.id}`}
              onSelect={() => go(() => void navigate({ to: "/task/$id", params: { id: String(r.id) } }))}
            >
              <SquareCheckIcon />
              <span className="truncate">{r.title}</span>
              {r.ticket && <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">{r.ticket}</span>}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {learnings.length > 0 && (
        <CommandGroup heading={t("palette.learnings")}>
          {learnings.map((r) => (
            <CommandItem
              key={`learning-${r.id}`}
              value={`learning-${r.id}`}
              onSelect={() => go(() => void navigate({ to: "/task/$id", params: { id: String(r.task_id) } }))}
            >
              <BookOpenIcon />
              <span className="truncate">{r.title}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  );
}

function Action({ icon, label, onSelect }: { icon: ReactNode; label: string; onSelect: () => void }) {
  return (
    <CommandItem value={label} onSelect={onSelect}>
      {icon}
      {label}
    </CommandItem>
  );
}

/**
 * The command palette (Ctrl+K / ⌘K, or the header button): finds tasks, learnings and technologies as you type
 * through the search API, and runs actions. Keyboard only: arrows, Enter, Escape.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const owner = useIsOwner();
  const navigate = useNavigate();
  const collect = useStartCollect();
  useShortcut(() => setOpen((o) => !o));

  const go = (action: () => void) => {
    setOpen(false);
    setText("");
    action();
  };
  const needle = text.trim().toLowerCase();
  const actions = [
    { icon: <HistoryIcon />, label: t("palette.go.home"), run: () => void navigate({ to: "/" }) },
    {
      icon: <SearchIcon />,
      label: t("palette.go.search"),
      run: () => void navigate({ to: "/search", search: text.trim() ? { q: text.trim() } : {} }),
    },
    { icon: <CpuIcon />, label: t("palette.go.tech"), run: () => void navigate({ to: "/tech", search: {} }) },
    {
      icon: <ChartColumnIcon />,
      label: t("palette.go.profile"),
      run: () => void navigate({ to: "/profile", search: {} }),
    },
    ...(owner
      ? [
          {
            icon: <ListChecksIcon />,
            label: t("palette.go.review"),
            run: () => void navigate({ to: "/tech", search: {}, hash: "review" }),
          },
          {
            icon: <SettingsIcon />,
            label: t("palette.go.settings"),
            run: () => void navigate({ to: "/settings", search: {} }),
          },
          { icon: <DownloadIcon />, label: t("palette.collect"), run: () => collect.mutate(undefined) },
        ]
      : []),
  ].filter((a) => !needle || a.label.toLowerCase().includes(needle));

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
      >
        <SearchIcon data-icon="inline-start" />
        <span className="hidden sm:inline">{t("nav.palette")}</span>
        <span className="sr-only sm:hidden">{t("nav.palette")}</span>
        <KbdGroup className="hidden sm:inline-flex">
          <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setText("");
        }}
      >
        <DialogContent className="top-1/3 translate-y-0 overflow-hidden rounded-xl! p-0" showCloseButton={false}>
          <DialogHeader className="sr-only">
            <DialogTitle>{t("palette.title")}</DialogTitle>
            <DialogDescription>{t("palette.description")}</DialogDescription>
          </DialogHeader>
          {/* results come from the server, already ranked: cmdk must not filter them again */}
          <Command shouldFilter={false}>
            <CommandInput placeholder={t("palette.placeholder")} value={text} onValueChange={setText} />
            <CommandList>
              <CommandEmpty>{t("palette.empty")}</CommandEmpty>
              <Results text={text} go={go} />
              {actions.length > 0 && (
                <CommandGroup heading={t("palette.actions")}>
                  {actions.map((a) => (
                    <Action key={a.label} icon={a.icon} label={a.label} onSelect={() => go(a.run)} />
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
