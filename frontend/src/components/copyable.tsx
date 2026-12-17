import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Result = "idle" | "copied" | "selected";

/**
 * A value with a Copy button that works on plain http too: the Clipboard API, then execCommand, and when both fail
 * the text is selected and a visible line says to press Ctrl+C / ⌘C. That line is also the live region.
 */
export function Copyable({ text }: { text: string }) {
  const [result, setResult] = useState<Result>("idle");
  const code = useRef<HTMLElement>(null);

  useEffect(() => {
    if (result === "idle") return;
    const timer = setTimeout(() => setResult("idle"), result === "copied" ? 2000 : 15000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    const ok = await copyText(text);
    if (!ok && code.current) getSelection()?.selectAllChildren(code.current);
    setResult(ok ? "copied" : "selected");
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-start gap-2 rounded-lg border bg-muted/50 p-2">
        <code ref={code} className="min-w-0 flex-1 font-mono text-sm break-all whitespace-pre-wrap">
          {text}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void copy()}
          aria-label={t("copy.label", { text })}
        >
          {result === "copied" ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {t(result === "copied" ? "copy.done" : "copy.button")}
        </Button>
      </div>
      <div
        role="status"
        className={cn("text-xs", result === "selected" ? "text-destructive" : "text-muted-foreground")}
      >
        {result === "copied" ? t("copy.done") : result === "selected" ? t("copy.selected") : ""}
      </div>
    </div>
  );
}
