import { Command } from "@commander-js/extra-typings";
import { closeDb, migrateDb, openDb, schemaVersion } from "../../db/client.ts";
import { OK, run } from "../run.ts";

export const migrateCommand = () =>
  new Command("migrate")
    .description("apply pending database migrations (backs up the database first)")
    .action((_opts, cmd) =>
      run(cmd, ({ out, dbFile }) => {
        const db = openDb(dbFile, { migrate: false });
        try {
          const r = migrateDb(db, dbFile);
          const version = schemaVersion(db);
          out.emit(
            { ...r, version },
            r.applied.length
              ? `applied ${r.applied.join(", ")}${r.backup ? ` (backup: ${r.backup})` : ""}`
              : `database is up to date (schema ${version})`,
          );
          return OK;
        } finally {
          closeDb(db);
        }
      }),
    );
