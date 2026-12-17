import { useMe, useUpdateInfo } from "@/features/session/use-me";
import { t } from "@/lib/i18n";

/** The version and channel ("0.4.0 (release)"), the caller's role, and a notice when a newer release exists. */
export function SiteFooter() {
  const me = useMe();
  const owner = me.role === "owner";
  const { data: update } = useUpdateInfo(owner && !me.demo);
  const role = me.demo ? t("footer.demo") : t(owner ? "footer.owner" : "footer.reader");
  return (
    <footer className="mx-auto flex w-full max-w-4xl flex-col gap-1 border-t px-4 py-4 text-xs text-muted-foreground sm:px-6">
      <p>
        devlog {me.version_label || me.version} · {role}
      </p>
      {update?.available && update.latest && (
        <p role="status" className="text-foreground">
          {t(update.reason === "not-at-tag" ? "footer.update.tag" : "footer.update", {
            latest: update.latest,
            current: update.current,
          })}
        </p>
      )}
    </footer>
  );
}
