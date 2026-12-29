import request from "supertest";
import { expect, it } from "vitest";
import {
  createAppWithAdmin,
  createAppWithSession,
  getMeStatus,
  logIn,
  readSessionCookie,
} from "./test-login.ts";

it("ends only the current session", async () => {
  const { app, cookie } = await createAppWithSession();
  const other = await logIn(app);

  const response = await request(app)
    .post("/auth/logout")
    .set("Cookie", cookie);

  expect(response.status).toBe(204);
  expect(await getMeStatus(app, cookie)).toBe(401);
  expect(await getMeStatus(app, other.cookie)).toBe(200);
});

it.each([
  ["test", false],
  ["production", true],
] as const)(
  "clears the session cookie in %s, Secure: %s",
  async (nodeEnv, secure) => {
    const { app } = await createAppWithAdmin(nodeEnv);
    const { cookie } = await logIn(app);

    const response = await request(app)
      .post("/auth/logout")
      .set("Cookie", cookie);

    const { token, attributes } = readSessionCookie(response);
    expect(token).toBe("");
    expect(attributes).toEqual(
      expect.arrayContaining([
        "Path=/",
        "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
        "HttpOnly",
        "SameSite=Lax",
      ]),
    );
    expect(attributes.includes("Secure")).toBe(secure);
  },
);

it("returns 401 without a valid session", async () => {
  const { app, cookie } = await createAppWithSession();
  await request(app).post("/auth/logout").set("Cookie", cookie);

  const withoutCookie = await request(app).post("/auth/logout");
  const withOldCookie = await request(app)
    .post("/auth/logout")
    .set("Cookie", cookie);

  expect(withoutCookie.status).toBe(401);
  expect(withOldCookie.status).toBe(401);
});
