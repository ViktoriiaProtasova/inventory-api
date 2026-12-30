import type { Express } from "express";
import request from "supertest";
import { expect } from "vitest";
import { createApp } from "../app.ts";
import type { Config } from "../config.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { createFirstAdmin } from "../employees/create-first-admin.ts";

export const USERNAME = "olena";
export const PASSWORD = "correct horse battery";

/** Creates the application with one admin, who is not logged in. */
export async function createAppWithAdmin(nodeEnv: Config["nodeEnv"] = "test") {
  const db = createTestDatabase();
  await createFirstAdmin(db, {
    ADMIN_USERNAME: USERNAME,
    ADMIN_PASSWORD: PASSWORD,
  });
  return { db, app: createApp(db, { nodeEnv }) };
}

/** Creates the application with one admin and logs in as them. */
export async function createAppWithSession() {
  const { db, app } = await createAppWithAdmin();
  return { db, app, ...(await logIn(app)) };
}

/** Logs in, optionally from a device that already has a cookie. */
export async function logIn(
  app: Express,
  { cookie = "", username = USERNAME } = {},
) {
  const response = await request(app)
    .post("/auth/login")
    .set("Cookie", cookie)
    .send({ username, password: PASSWORD });
  const { token } = readSessionCookie(response);
  return { token, cookie: `session=${token}` };
}

/** Creates a storekeeper with `PASSWORD` through the API, as an admin. */
export async function createStorekeeper(
  app: Express,
  adminCookie: string,
  username: string,
) {
  const response = await request(app)
    .post("/employees")
    .set("Cookie", adminCookie)
    .send({ username, password: PASSWORD, role: "storekeeper" });
  expect(response.status).toBe(201);
}

/** Creates the application with admin olena and storekeeper taras, logged in. */
export async function createAppWithStorekeeper() {
  const { db, app, cookie: adminCookie } = await createAppWithSession();
  await createStorekeeper(app, adminCookie, "taras");
  const { cookie } = await logIn(app, { username: "taras" });
  return { db, app, adminCookie, cookie };
}

/** Creates admin petro through the API, logs in as them, returns the cookie. */
export async function logInAsSecondAdmin(app: Express, cookie: string) {
  const response = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send({ username: "petro", password: PASSWORD, role: "admin" });
  expect(response.status).toBe(201);
  return (await logIn(app, { username: "petro" })).cookie;
}

/** Returns 200 if the cookie belongs to a valid session, otherwise 401. */
export async function getMeStatus(app: Express, cookie: string) {
  const response = await request(app).get("/auth/me").set("Cookie", cookie);
  return response.status;
}

/** Splits the only `Set-Cookie` header into the token and the attributes. */
export function readSessionCookie(response: request.Response) {
  const cookies = response.get("Set-Cookie") ?? [];
  expect(cookies).toHaveLength(1);
  const [pair = "", ...attributes] = (cookies[0] ?? "").split("; ");
  expect(pair).toMatch(/^session=/);
  return { token: pair.slice("session=".length), attributes };
}
