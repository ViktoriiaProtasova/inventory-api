import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { applyMigrations, openDatabase } from "./database.ts";
import { createTestDatabase } from "./test-database.ts";

it("creates missing folders and opens a database file", () => {
  const root = mkdtempSync(join(tmpdir(), "inventory-api-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "nested", "inventory.db");

  const db = openDatabase(path);
  try {
    applyMigrations(db);
    expect(db.get(sql`SELECT 1 AS value`)).toEqual({ value: 1 });
  } finally {
    db.$client.close();
  }

  expect(existsSync(path)).toBe(true);
});

it("gives each test database its own data", () => {
  const first = createTestDatabase();
  const second = createTestDatabase();

  first.run(sql`CREATE TABLE probe (id INTEGER)`);

  expect(
    second.all(sql`SELECT name FROM sqlite_master WHERE name = 'probe'`),
  ).toEqual([]);
});
