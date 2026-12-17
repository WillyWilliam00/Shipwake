import type { ReactNode } from "react";

/** One step of the wizard: its title (the page's h2), what it is for, then its content. */
export function StepPanel({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <section aria-labelledby="step-title" className="flex min-w-0 flex-col gap-4">
      <h2 id="step-title" className="font-heading text-xl font-semibold">
        {title}
      </h2>
      {lead && <p className="text-sm text-muted-foreground">{lead}</p>}
      {children}
    </section>
  );
}

/** A subsection of a step. */
export function StepSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}
