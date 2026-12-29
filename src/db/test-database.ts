import { onTestFinished } from "vitest";
import { applyMigrations, type Database, openDatabase } from "./database.ts";

/** Opens a fresh in-memory database that closes when the current test ends. */
export function createTestDatabase(): Database {
  const db = openDatabase(":memory:");
  onTestFinished(() => {
    db.$client.close();
  });
  applyMigrations(db);
  return db;
}
