import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  applyMigrations,
  closeDatabase,
  openDatabase,
} from "../db/database.ts";
import { employees } from "../db/schema.ts";

const SCRIPT = join(import.meta.dirname, "admin-create.ts");
const PASSWORD = "correct horse battery";

// Each test starts separate processes, which is slow on a busy computer.
vi.setConfig({ testTimeout: 20_000 });

/** Creates a migrated database file: another process cannot share `:memory:`. */
function createDatabaseFile() {
  const root = mkdtempSync(join(tmpdir(), "inventory-api-"));
  const path = join(root, "inventory.db");
  const db = openDatabase(path);
  onTestFinished(() => {
    closeDatabase(db);
    rmSync(root, { recursive: true, force: true });
  });
  applyMigrations(db);
  return { db, path };
}

async function runScript(databasePath: string, env: NodeJS.ProcessEnv) {
  const {
    ADMIN_USERNAME: _username,
    ADMIN_PASSWORD: _password,
    ...inherited
  } = process.env;
  const child = spawn(process.execPath, [SCRIPT], {
    env: { ...inherited, DATABASE_PATH: databasePath, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exitCode = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
  ]);
  return { exitCode: await exitCode, stdout, stderr };
}

it("creates an admin with a lowercase username and does not print the password", async () => {
  const { db, path } = createDatabaseFile();

  const result = await runScript(path, {
    ADMIN_USERNAME: "Olena.K",
    ADMIN_PASSWORD: PASSWORD,
  });

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain("olena.k");
  expect(result.stdout).not.toContain(PASSWORD);
  expect(db.select().from(employees).all()).toEqual([
    {
      id: 1,
      username: "olena.k",
      passwordHash: expect.stringMatching(
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
      ),
      role: "admin",
      active: true,
    },
  ]);
});

it.each([
  ["without the variables", {}],
  [
    "with other valid values",
    { ADMIN_USERNAME: "second", ADMIN_PASSWORD: "another long password" },
  ],
])("changes nothing when an admin exists, %s", async (_name, env) => {
  const { db, path } = createDatabaseFile();
  await runScript(path, {
    ADMIN_USERNAME: "first",
    ADMIN_PASSWORD: PASSWORD,
  });
  const before = db.select().from(employees).all();

  const result = await runScript(path, env);

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toMatch(/admin already exists/i);
  expect(before).toHaveLength(1);
  expect(db.select().from(employees).all()).toEqual(before);
});

it.each([
  ["missing", "ADMIN_USERNAME", undefined],
  ["empty", "ADMIN_USERNAME", ""],
  ["too short", "ADMIN_USERNAME", "ab"],
  ["too long", "ADMIN_USERNAME", "a".repeat(33)],
  ["made of other characters", "ADMIN_USERNAME", "олена"],
  ["missing", "ADMIN_PASSWORD", undefined],
  ["empty", "ADMIN_PASSWORD", ""],
  ["too short", "ADMIN_PASSWORD", "elevenchars"],
  ["too long", "ADMIN_PASSWORD", "x".repeat(129)],
])("fails when a value is %s and names %s", async (_name, variable, value) => {
  const { db, path } = createDatabaseFile();

  const result = await runScript(path, {
    ADMIN_USERNAME: "olena",
    ADMIN_PASSWORD: PASSWORD,
    [variable]: value,
  });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(`${variable}: `);
  const output = result.stdout + result.stderr;
  expect(output).not.toContain(PASSWORD);
  if (value) expect(output).not.toContain(value);
  expect(db.select().from(employees).all()).toEqual([]);
});

it.each([
  ["shortest", "a_1", "twelve chars"],
  ["longest", "a".repeat(32), "x".repeat(128)],
])("accepts the %s allowed values", async (_name, username, password) => {
  const { db, path } = createDatabaseFile();

  const result = await runScript(path, {
    ADMIN_USERNAME: username,
    ADMIN_PASSWORD: password,
  });

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(db.select().from(employees).all()).toMatchObject([{ username }]);
});

it("fails when the username belongs to a storekeeper", async () => {
  const { db, path } = createDatabaseFile();
  // The API cannot lead to this state: only an admin creates storekeepers.
  db.insert(employees)
    .values({ username: "olena", passwordHash: "unused", role: "storekeeper" })
    .run();

  const result = await runScript(path, {
    ADMIN_USERNAME: "Olena",
    ADMIN_PASSWORD: PASSWORD,
  });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toMatch(/ADMIN_USERNAME: .*storekeeper/);
  expect(result.stdout + result.stderr).not.toContain(PASSWORD);
  expect(db.select().from(employees).all()).toMatchObject([
    { username: "olena", role: "storekeeper" },
  ]);
});

it("creates one admin when two runs happen at the same time", async () => {
  const { db, path } = createDatabaseFile();

  const results = await Promise.all(
    ["first", "second"].map((username) =>
      runScript(path, { ADMIN_USERNAME: username, ADMIN_PASSWORD: PASSWORD }),
    ),
  );

  expect(results.map((result) => result.exitCode)).toEqual([0, 0]);
  expect(db.select().from(employees).all()).toHaveLength(1);
});
