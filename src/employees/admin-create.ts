import { loadConfig } from "../config.ts";
import { closeDatabase, openDatabase } from "../db/database.ts";
import { createFirstAdmin } from "./create-first-admin.ts";

try {
  const { databasePath } = loadConfig(process.env);
  const db = openDatabase(databasePath);
  try {
    const username = await createFirstAdmin(db, process.env);
    console.log(
      username === undefined
        ? "An admin already exists. Nothing was changed."
        : `Admin "${username}" was created.`,
    );
  } finally {
    closeDatabase(db);
  }
} catch (error) {
  // Only the message: a database error object also holds the query parameters.
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`Admin was not created.\n${reason}`);
  process.exitCode = 1;
}
