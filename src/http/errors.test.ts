import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { handleError } from "./errors.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("returns 404 in the shared format for an unknown path", async () => {
  const response = await request(
    createApp(createTestDatabase(), { nodeEnv: "test" }),
  ).get("/missing");

  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    error: { code: "NOT_FOUND", message: "Cannot GET /missing" },
  });
});

it("returns 400 in the shared format for invalid JSON", async () => {
  const response = await request(
    createApp(createTestDatabase(), { nodeEnv: "test" }),
  )
    .post("/missing")
    .set("Content-Type", "application/json")
    .send("{ invalid");

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.any(String) },
  });
});

it("keeps other client error statuses, such as 413", async () => {
  const response = await request(
    createApp(createTestDatabase(), { nodeEnv: "test" }),
  )
    .post("/missing")
    .send({ value: "x".repeat(200 * 1024) });

  expect(response.status).toBe(413);
  expect(response.body).toEqual({
    error: { code: "PAYLOAD_TOO_LARGE", message: expect.any(String) },
  });
});

it("returns 500 without details and logs an unexpected error", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("secret detail");
  const app = express();
  app.get("/fail", () => {
    throw failure;
  });
  app.use(handleError);

  const response = await request(app).get("/fail");

  expect(response.status).toBe(500);
  expect(response.body).toEqual({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "Internal Server Error",
    },
  });
  expect(log).toHaveBeenCalledWith("Unexpected error:", failure);
});
