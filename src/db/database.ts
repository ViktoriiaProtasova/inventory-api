import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import SqliteClient from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const migrationsFolder = join(import.meta.dirname, "../../drizzle");

export type Database = ReturnType<typeof openDatabase>;

export function openDatabase(path: string) {
  // better-sqlite3 creates the file, but not its parent folder.
  mkdirSync(dirname(path), { recursive: true });
  return drizzle(new SqliteClient(path));
}

export function applyMigrations(db: Database): void {
  migrate(db, { migrationsFolder });
}
