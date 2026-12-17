import { KINDS, type Kind, type TechSummary } from "@shipwake/shared";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equalsString,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnFiltersState,
  type SortingState,
} from "@tanstack/react-table";
import { Link } from "@tanstack/react-router";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SortColumn, TechTableView } from "./view";
import { WhereFrom } from "./where-from";

const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  filterFns: { equalsString: filterFn_equalsString },
});

const helper = createColumnHelper<typeof features, TechSummary>();

const columns = helper.columns([
  helper.accessor("name", {
    header: t("tech.col.name"),
    sortFn: "alphanumeric",
    // the name or one of its other names
    filterFn: (row, _id, value: string) => {
      const needle = value.toLowerCase();
      return [row.original.name, ...row.original.aliases].some((x) => x.toLowerCase().includes(needle));
    },
  }),
  helper.accessor("kind", { header: t("tech.col.kind"), sortFn: "alphanumeric", filterFn: "equalsString" }),
  helper.accessor("tasks", { header: t("tech.col.tasks"), sortFn: "basic", sortDescFirst: true }),
  helper.accessor("learnings", { header: t("tech.col.learnings"), sortFn: "basic", sortDescFirst: true }),
]);

/** Narrow screens keep the name, the tasks and "Where from?". */
const COLUMN_CLASS: Record<string, string> = {
  kind: "hidden sm:table-cell",
  learnings: "hidden sm:table-cell",
};
const NUMERIC = new Set(["tasks", "learnings"]);

const ALL = "all";

/**
 * Every technology (TanStack Table): sort by any column, filter by kind and by name or alias. The state is the
 * route's (`view`), changed through `onChange`.
 */
export function TechTable({
  technologies,
  view,
  onChange,
}: {
  technologies: TechSummary[];
  view: TechTableView;
  onChange: (next: Partial<TechTableView>) => void;
}) {
  const sorting: SortingState = [{ id: view.sort, desc: view.desc }];
  const columnFilters: ColumnFiltersState = [
    ...(view.kind ? [{ id: "kind", value: view.kind }] : []),
    ...(view.name ? [{ id: "name", value: view.name }] : []),
  ];
  const table = useTable({
    features,
    columns,
    data: technologies,
    state: { sorting, columnFilters },
    enableSortingRemoval: false,
    onSortingChange: (updater) => {
      const [next] = typeof updater === "function" ? updater(sorting) : updater;
      if (next) onChange({ sort: next.id as SortColumn, desc: next.desc });
    },
  });
  const rows = table.getRowModel().rows;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Field>
          <FieldLabel htmlFor="tech-name">{t("tech.filter.name")}</FieldLabel>
          <Input
            id="tech-name"
            type="search"
            value={view.name ?? ""}
            onChange={(e) => onChange({ name: e.target.value || undefined })}
            autoComplete="off"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="tech-kind">{t("tech.filter.kind")}</FieldLabel>
          <Select
            value={view.kind ?? ALL}
            onValueChange={(v) => onChange({ kind: v === ALL ? undefined : (v as Kind) })}
          >
            <SelectTrigger id="tech-kind" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL}>{t("tech.filter.all")}</SelectItem>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const Icon = sorted === "asc" ? ArrowUpIcon : sorted === "desc" ? ArrowDownIcon : ArrowUpDownIcon;
                const label = String(header.column.columnDef.header);
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    className={cn(COLUMN_CLASS[header.id], NUMERIC.has(header.id) && "text-right")}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-mx-2"
                      onClick={header.column.getToggleSortingHandler()}
                      aria-label={t("tech.sort", { column: label })}
                    >
                      {label}
                      <Icon data-icon="inline-end" aria-hidden />
                    </Button>
                  </TableHead>
                );
              })}
              <TableHead>
                <span className="sr-only">{t("tech.col.origins")}</span>
              </TableHead>
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const x = row.original;
            return (
              <TableRow key={row.id}>
                <TableCell className="max-w-48 whitespace-normal sm:max-w-none">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      to="/tech/$id"
                      params={{ id: String(x.id) }}
                      className="font-medium break-words underline-offset-4 hover:underline"
                    >
                      {x.name}
                    </Link>
                    {x.is_new && <Badge variant="outline">{t("tech.new")}</Badge>}
                  </div>
                  {x.aliases.length > 0 && (
                    <div className="text-xs break-words text-muted-foreground">
                      {t("tech.aka", { aliases: x.aliases.slice(0, 4).join(", ") })}
                    </div>
                  )}
                </TableCell>
                <TableCell className={COLUMN_CLASS.kind}>{x.kind}</TableCell>
                <TableCell className="text-right tabular-nums">{x.tasks}</TableCell>
                <TableCell className={cn(COLUMN_CLASS.learnings, "text-right tabular-nums")}>{x.learnings}</TableCell>
                <TableCell className="text-right">
                  <WhereFrom tech={x} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">{t("tech.filter.none")}</p>}
    </div>
  );
}
