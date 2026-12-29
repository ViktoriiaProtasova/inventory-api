import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { applyMigrations, closeDatabase, openDatabase } from "./database.ts";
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
    closeDatabase(db);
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

it("names DATABASE_PATH when the path cannot be used", () => {
  const root = mkdtempSync(join(tmpdir(), "inventory-api-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "file");
  writeFileSync(file, "");

  expect(() => openDatabase(root)).toThrow(/DATABASE_PATH/);
  expect(() => openDatabase(join(file, "inventory.db"))).toThrow(
    /DATABASE_PATH/,
  );
});
