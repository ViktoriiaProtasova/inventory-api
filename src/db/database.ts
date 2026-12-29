import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import SqliteClient from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const migrationsFolder = join(import.meta.dirname, "../../drizzle");

export type Database = ReturnType<typeof openDatabase>;

export function openDatabase(path: string) {
  try {
    // better-sqlite3 creates the file, but not its parent folder.
    mkdirSync(dirname(path), { recursive: true });
    return drizzle(new SqliteClient(path));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Cannot open the database file "${path}" (DATABASE_PATH): ${reason}`,
      { cause: error },
    );
  }
}

export function closeDatabase(db: Database): void {
  db.$client.close();
}

export function applyMigrations(db: Database): void {
  migrate(db, { migrationsFolder });
}
