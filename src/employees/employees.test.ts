import { format } from "node:util";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import {
  createAppWithSession,
  createStorekeeper,
  logIn,
  PASSWORD,
} from "../auth/test-login.ts";

const VALID = { username: "taras", password: PASSWORD, role: "storekeeper" };

afterEach(() => {
  vi.restoreAllMocks();
});

it.each(["admin", "storekeeper"])(
  "creates an employee with role %s, who can log in",
  async (role) => {
    const { app, cookie } = await createAppWithSession();
    const employee = { id: 2, username: "taras", role, active: true };

    const created = await request(app)
      .post("/employees")
      .set("Cookie", cookie)
      .send({ username: "Taras", password: PASSWORD, role });
    const login = await request(app)
      .post("/auth/login")
      .send({ username: "taras", password: PASSWORD });

    expect(created.status).toBe(201);
    expect(created.body).toEqual(employee);
    expect(login.status).toBe(200);
    expect(login.body).toEqual(employee);
  },
);

it.each([
  ["no body", undefined, ["username", "password", "role"]],
  ["an empty object", {}, ["username", "password", "role"]],
  ["a short username", { ...VALID, username: "ta" }, ["username"]],
  ["a long username", { ...VALID, username: "t".repeat(33) }, ["username"]],
  ["a space in the username", { ...VALID, username: "ta ras" }, ["username"]],
  ["a non-Latin username", { ...VALID, username: "тарас" }, ["username"]],
  ["a number as username", { ...VALID, username: 12345 }, ["username"]],
  ["a short password", { ...VALID, password: "x".repeat(11) }, ["password"]],
  ["a long password", { ...VALID, password: "x".repeat(129) }, ["password"]],
  ["null as password", { ...VALID, password: null }, ["password"]],
  ["an unknown role", { ...VALID, role: "owner" }, ["role"]],
  ["a role in another case", { ...VALID, role: "Admin" }, ["role"]],
])("returns 400 that names the fields for %s", async (_name, body, fields) => {
  const { app, cookie } = await createAppWithSession();

  const response = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send(body);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.any(String) },
  });
  const problems: string[] = response.body.error.message.split("; ");
  expect(problems.map((problem) => problem.split(":")[0])).toEqual(fields);
});

it.each([
  ["shortest", { username: "a.b", password: "x".repeat(12) }],
  ["longest", { username: "a_-9".repeat(8), password: "x".repeat(128) }],
  ["with spaces around the password", { password: "  twelve chars  " }],
])("accepts the %s allowed values as they are", async (_name, values) => {
  const { app, cookie } = await createAppWithSession();
  const body = { ...VALID, ...values };

  const created = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send(body);
  const login = await request(app).post("/auth/login").send(body);

  expect(created.status).toBe(201);
  expect(login.status).toBe(200);
});

it.each(["olena", "OLENA"])(
  "returns 409 for %s when olena is taken",
  async (username) => {
    const { app, cookie } = await createAppWithSession();

    const response = await request(app)
      .post("/employees")
      .set("Cookie", cookie)
      .send({ ...VALID, username });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: "CONFLICT", message: "The username is already taken" },
    });
  },
);

it("lists all employees without their passwords", async () => {
  const { app, cookie } = await createAppWithSession();
  await createStorekeeper(app, cookie, "taras");

  const response = await request(app).get("/employees").set("Cookie", cookie);

  expect(response.status).toBe(200);
  expect(response.body).toEqual([
    { id: 1, username: "olena", role: "admin", active: true },
    { id: 2, username: "taras", role: "storekeeper", active: true },
  ]);
});

it("returns 403 to a storekeeper and creates nothing", async () => {
  const { app, cookie: adminCookie } = await createAppWithSession();
  await createStorekeeper(app, adminCookie, "taras");
  const { cookie } = await logIn(app, { username: "taras" });

  const list = await request(app).get("/employees").set("Cookie", cookie);
  const create = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send({ ...VALID, username: "ivan" });
  const invalid = await request(app).post("/employees").set("Cookie", cookie);

  for (const response of [list, create, invalid]) {
    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: "FORBIDDEN", message: "Only an admin can do this" },
    });
  }
  const { body } = await request(app)
    .get("/employees")
    .set("Cookie", adminCookie);
  expect(body).toHaveLength(2);
});

it("returns 401 without a session", async () => {
  const { app } = await createAppWithSession();

  const list = await request(app).get("/employees");
  const create = await request(app).post("/employees").send(VALID);

  expect(list.status).toBe(401);
  expect(create.status).toBe(401);
});

it("does not log the password or its hash when the insert fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { db, app, cookie } = await createAppWithSession();
  db.$client.exec(`
    CREATE TRIGGER fail_insert BEFORE INSERT ON employees
    BEGIN SELECT RAISE(ABORT, 'forced failure'); END
  `);

  const response = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send(VALID);

  expect(response.status).toBe(500);
  expect(response.body).toEqual({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "Internal Server Error",
    },
  });
  // The text that the console prints, with the properties and cause of errors.
  const output = log.mock.calls.map((args) => format(...args)).join("\n");
  expect(output).toContain("forced failure");
  expect(output).not.toContain("$argon2id$");
  expect(output).not.toContain(PASSWORD);
});
