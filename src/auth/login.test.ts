import { createHash } from "node:crypto";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Config } from "../config.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { createFirstAdmin } from "../employees/create-first-admin.ts";

const USERNAME = "olena";
const PASSWORD = "correct horse battery";

async function createAppWithAdmin(nodeEnv: Config["nodeEnv"] = "test") {
  const db = createTestDatabase();
  await createFirstAdmin(db, {
    ADMIN_USERNAME: USERNAME,
    ADMIN_PASSWORD: PASSWORD,
  });
  return { db, app: createApp(db, { nodeEnv }) };
}

/** Splits the only `Set-Cookie` header into the token and the attributes. */
function readSessionCookie(response: request.Response) {
  const cookies = response.get("Set-Cookie") ?? [];
  expect(cookies).toHaveLength(1);
  const [pair = "", ...attributes] = (cookies[0] ?? "").split("; ");
  expect(pair).toMatch(/^session=/);
  return { token: pair.slice("session=".length), attributes };
}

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
