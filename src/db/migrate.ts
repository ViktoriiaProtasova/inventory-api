import { loadConfig } from "../config.ts";
import { applyMigrations, openDatabase } from "./database.ts";

try {
  const { databasePath } = loadConfig(process.env);
  const db = openDatabase(databasePath);
  try {
    applyMigrations(db);
    console.log(`Migrations applied to ${databasePath}`);
  } finally {
    db.$client.close();
  }
} catch (error) {
  console.error("Migration failed:", error);
  process.exitCode = 1;
}
