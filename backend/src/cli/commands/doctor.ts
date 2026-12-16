import { Command } from "@commander-js/extra-typings";
import { doctor } from "../../services/doctor.ts";
import { ATTENTION, OK, run } from "../run.ts";

export const doctorCommand = () =>
  new Command("doctor")
    .description("check requirements and setup; says how to fix each problem and who must do it (exit 3 on problems)")
    .action((_opts, cmd) =>
      run(cmd, ({ out }) => {
        const result = doctor();
        const lines = result.checks.map((c) => {
          const mark = c.ok ? "ok  " : c.required ? "FAIL" : "warn";
          return `[${mark}] ${c.id.padEnd(10)} ${c.detail}${c.fix ? `\n            fix (${c.needs}): ${c.fix}` : ""}`;
        });
        if (result.next)
          lines.push("", `next: ${result.next.fix}${result.next.needs === "human" ? "   (needs you)" : ""}`);
        out.emit(result, lines.join("\n"));
        return result.ok ? OK : ATTENTION;
      }),
    );
