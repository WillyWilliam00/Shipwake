import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

/** A line of small facts (ticket, repository, date…) separated by gaps. */
export function Meta({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">{children}</div>;
}

/** A ticket key, set apart from the text around it. */
export function Ticket({ ticket }: { ticket: string | null | undefined }) {
  return ticket ? (
    <Badge variant="outline" className="font-mono">
      {ticket}
    </Badge>
  ) : null;
}
