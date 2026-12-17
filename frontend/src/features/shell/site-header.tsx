import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIsOwner } from "@/features/session/use-me";
import { t } from "@/lib/i18n";

function NavLink({ to, children }: { to: LinkProps["to"]; children: ReactNode }) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === "/", includeSearch: false }}
      className="rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      {children}
    </Link>
  );
}

/** The brand, the main navigation (Settings for the owner only) and, on the right, `actions` (the command palette). */
export function SiteHeader({ actions }: { actions?: ReactNode }) {
  const owner = useIsOwner();
  return (
    <header className="border-b">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link to="/" className="font-heading text-lg font-semibold">
          {t("app.name")}
        </Link>
        <nav aria-label={t("nav.label")} className="order-last w-full sm:order-none sm:w-auto">
          <ul className="flex flex-wrap gap-1">
            <li>
              <NavLink to="/">{t("nav.home")}</NavLink>
            </li>
            <li>
              <NavLink to="/search">{t("nav.search")}</NavLink>
            </li>
            <li>
              <NavLink to="/tech">{t("nav.tech")}</NavLink>
            </li>
            <li>
              <NavLink to="/profile">{t("nav.profile")}</NavLink>
            </li>
            {owner && (
              <li>
                <NavLink to="/settings">{t("nav.settings")}</NavLink>
              </li>
            )}
          </ul>
        </nav>
        <div className="ml-auto">{actions}</div>
      </div>
    </header>
  );
}
