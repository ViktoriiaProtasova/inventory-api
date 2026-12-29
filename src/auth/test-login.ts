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
  const response = await request(app)
    .post("/auth/login")
    .send({ username: USERNAME, password: PASSWORD });
  const { token } = readSessionCookie(response);
  return { db, app, token, cookie: `session=${token}` };
}

/** Splits the only `Set-Cookie` header into the token and the attributes. */
export function readSessionCookie(response: request.Response) {
  const cookies = response.get("Set-Cookie") ?? [];
  expect(cookies).toHaveLength(1);
  const [pair = "", ...attributes] = (cookies[0] ?? "").split("; ");
  expect(pair).toMatch(/^session=/);
  return { token: pair.slice("session=".length), attributes };
}
