import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { employees } from "../db/schema.ts";
import { createAppWithAdmin, createAppWithSession } from "./test-login.ts";

afterEach(() => {
  vi.useRealTimers();
});

const UNAUTHORIZED = {
  error: { code: "UNAUTHORIZED", message: "Authentication required" },
};

it.each([
  ["GET", "/auth/me"],
  ["GET", "/missing"],
  ["GET", "/auth/login"],
  ["POST", "/health"],
  ["DELETE", "/missing"],
  ["OPTIONS", "/health"],
  ["OPTIONS", "/auth/login"],
])("returns 401 without a session for %s %s", async (method, path) => {
  const { app } = await createAppWithAdmin();

  const response =
    await request(app)[
      method.toLowerCase() as "get" | "post" | "delete" | "options"
    ](path);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(UNAUTHORIZED);
});

it("returns the current employee from GET /auth/me", async () => {
  const { app, cookie } = await createAppWithSession();

  const response = await request(app).get("/auth/me").set("Cookie", cookie);

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    id: 1,
    username: "olena",
    role: "admin",
    active: true,
  });
});

it("keeps a session for 7 days after login, even if it is used", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T12:00:00Z") });
  const { app, cookie } = await createAppWithSession();
  const statusAt = async (time: string) => {
    vi.setSystemTime(new Date(time));
    const response = await request(app).get("/auth/me").set("Cookie", cookie);
    return response.status;
  };

  expect(await statusAt("2026-01-05T12:00:00Z")).toBe(200);
  expect(await statusAt("2026-01-08T11:59:59.999Z")).toBe(200);
  expect(await statusAt("2026-01-08T12:00:00Z")).toBe(401);
});

it("returns 401 for the session of a deactivated employee", async () => {
  const { db, app, cookie } = await createAppWithSession();
  // Not through the API, because that would also delete the session.
  db.update(employees).set({ active: false }).run();

  const response = await request(app).get("/auth/me").set("Cookie", cookie);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(UNAUTHORIZED);
});

it.each([
  ["an unknown token", () => `session=${"A".repeat(43)}`],
  ["an altered token", (token: string) => `session=${token.slice(1)}`],
  ["a token in another case", (token: string) => `session=${swapCase(token)}`],
  ["an empty token", () => "session="],
  ["a cookie with another name", (token: string) => `my-session=${token}`],
])("returns 401 for %s", async (_name, makeCookie) => {
  const { app, token } = await createAppWithSession();

  const response = await request(app)
    .get("/auth/me")
    .set("Cookie", makeCookie(token));

  expect(response.status).toBe(401);
  expect(response.body).toEqual(UNAUTHORIZED);
});

it("finds the session among other cookies", async () => {
  const { app, cookie } = await createAppWithSession();

  const response = await request(app)
    .get("/auth/me")
    .set("Cookie", `theme=dark; ${cookie}; lang=uk`);

  expect(response.status).toBe(200);
});

it.each([
  ["an invalid", "{ invalid"],
  ["a too large", JSON.stringify({ value: "x".repeat(200 * 1024) })],
])("returns 401 for %s body without a session", async (_name, body) => {
  const { app } = await createAppWithAdmin();

  const response = await request(app)
    .post("/missing")
    .set("Content-Type", "application/json")
    .send(body);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(UNAUTHORIZED);
});

function swapCase(text: string): string {
  return text.replace(/[a-z]/gi, (letter) =>
    letter === letter.toLowerCase()
      ? letter.toUpperCase()
      : letter.toLowerCase(),
  );
}
