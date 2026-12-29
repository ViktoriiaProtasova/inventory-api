import { createHash } from "node:crypto";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import {
  createAppWithAdmin,
  createAppWithSession,
  createStorekeeper,
  getMeStatus,
  logIn,
  PASSWORD,
  readSessionCookie,
  USERNAME,
} from "./test-login.ts";

afterEach(() => {
  vi.useRealTimers();
});

it.each(["olena", "OLENA", "Olena"])(
  "logs in as %s and returns the employee",
  async (username) => {
    const { app } = await createAppWithAdmin();

    const response = await request(app)
      .post("/auth/login")
      .send({ username, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: 1,
      username: "olena",
      role: "admin",
      active: true,
    });
  },
);

it.each([
  ["development", false],
  ["test", false],
  ["production", true],
] as const)(
  "sets the session cookie in %s, Secure: %s",
  async (nodeEnv, secure) => {
    const { app } = await createAppWithAdmin(nodeEnv);

    const response = await request(app)
      .post("/auth/login")
      .send({ username: USERNAME, password: PASSWORD });

    const { token, attributes } = readSessionCookie(response);
    // 32 bytes in base64url.
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(attributes).toEqual(
      expect.arrayContaining([
        "Max-Age=604800",
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
      ]),
    );
    expect(attributes.includes("Secure")).toBe(secure);
  },
);

it("gives each login its own token", async () => {
  const { app } = await createAppWithAdmin();
  const login = () =>
    request(app)
      .post("/auth/login")
      .send({ username: USERNAME, password: PASSWORD });

  const first = readSessionCookie(await login());
  const second = readSessionCookie(await login());

  expect(first.token).not.toBe(second.token);
});

it("replaces the session of the same device", async () => {
  const { app, cookie: oldCookie } = await createAppWithSession();
  const otherDevice = await logIn(app);

  const { cookie: newCookie } = await logIn(app, { cookie: oldCookie });

  expect(await getMeStatus(app, oldCookie)).toBe(401);
  expect(await getMeStatus(app, newCookie)).toBe(200);
  expect(await getMeStatus(app, otherDevice.cookie)).toBe(200);
});

it("replaces the session of another employee on a shared computer", async () => {
  const { app, cookie: oldCookie } = await createAppWithSession();
  await createStorekeeper(app, oldCookie, "taras");

  const { cookie: newCookie } = await logIn(app, {
    cookie: oldCookie,
    username: "taras",
  });

  expect(await getMeStatus(app, oldCookie)).toBe(401);
  const me = await request(app).get("/auth/me").set("Cookie", newCookie);
  expect(me.status).toBe(200);
  expect(me.body).toEqual({
    id: 2,
    username: "taras",
    role: "storekeeper",
    active: true,
  });
});

it("deletes the expired sessions of all employees", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T12:00:00Z") });
  const { app, cookie: expired } = await createAppWithSession();
  await createStorekeeper(app, expired, "taras");
  const { cookie: expiredOfOther } = await logIn(app, { username: "taras" });
  vi.setSystemTime(new Date("2026-01-01T12:00:00.001Z"));
  const { cookie: active } = await logIn(app, { username: "taras" });

  vi.setSystemTime(new Date("2026-01-08T12:00:00Z"));
  await logIn(app);

  // Back in time, only a deleted session is still invalid.
  vi.setSystemTime(new Date("2026-01-02T12:00:00Z"));
  expect(await getMeStatus(app, expired)).toBe(401);
  expect(await getMeStatus(app, expiredOfOther)).toBe(401);
  expect(await getMeStatus(app, active)).toBe(200);
});

it.each([
  [
    "wrong credentials",
    { username: USERNAME, password: "wrong password" },
    401,
  ],
  ["a missing password", { username: USERNAME }, 400],
])("keeps the session after a login with %s", async (_name, body, status) => {
  const { app, cookie } = await createAppWithSession();

  const response = await request(app)
    .post("/auth/login")
    .set("Cookie", cookie)
    .send(body);

  expect(response.status).toBe(status);
  expect(await getMeStatus(app, cookie)).toBe(200);
});

it.each([
  ["an unknown username", { username: "nobody", password: PASSWORD }],
  ["a wrong password", { username: USERNAME, password: "wrong password" }],
  [
    "a password in another case",
    { username: USERNAME, password: PASSWORD.toUpperCase() },
  ],
  [
    "a password with an extra space",
    { username: USERNAME, password: `${PASSWORD} ` },
  ],
  ["values that break the rules", { username: "?", password: "short" }],
  ["empty values", { username: "", password: "" }],
])("returns the same 401 without a cookie for %s", async (_name, body) => {
  const { app } = await createAppWithAdmin();

  const response = await request(app).post("/auth/login").send(body);

  expect(response.status).toBe(401);
  expect(response.body).toEqual({
    error: { code: "UNAUTHORIZED", message: "Wrong username or password" },
  });
  expect(response.get("Set-Cookie")).toBeUndefined();
});

it.each([
  ["invalid JSON", "{ invalid"],
  ["no body", ""],
  ["an array", "[]"],
  ["no username", JSON.stringify({ password: PASSWORD })],
  ["no password", JSON.stringify({ username: USERNAME })],
  ["a number as username", JSON.stringify({ username: 1, password: PASSWORD })],
  ["null as password", JSON.stringify({ username: USERNAME, password: null })],
])("returns 400 in the shared format for %s", async (_name, body) => {
  const { app } = await createAppWithAdmin();

  const response = await request(app)
    .post("/auth/login")
    .set("Content-Type", "application/json")
    .send(body);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.any(String) },
  });
});

it("stores neither the password nor the token in readable form", async () => {
  const { db, app } = await createAppWithAdmin();
  const response = await request(app)
    .post("/auth/login")
    .send({ username: USERNAME, password: PASSWORD });
  const { token } = readSessionCookie(response);

  const contents = db.$client.serialize().toString("latin1");

  expect(contents).toContain("$argon2id$");
  expect(contents).toContain(createHash("sha256").update(token).digest("hex"));
  expect(contents).not.toContain(PASSWORD);
  expect(contents).not.toContain(token);
});
