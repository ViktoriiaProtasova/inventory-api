import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { closeDatabase } from "../db/database.ts";
import { createTestDatabase } from "../db/test-database.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("returns 200 when the database responds", async () => {
  const response = await request(
    createApp(createTestDatabase(), { nodeEnv: "test" }),
  ).get("/health");

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: "ok" });
  expect(response.headers).not.toHaveProperty("x-powered-by");
});

it("returns 503 and logs the details when the database fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const db = createTestDatabase();
  closeDatabase(db);

  const response = await request(createApp(db, { nodeEnv: "test" })).get(
    "/health",
  );

  expect(response.status).toBe(503);
  expect(response.body).toEqual({ status: "error" });
  expect(log).toHaveBeenCalledWith("Health check failed:", expect.any(Error));
});
