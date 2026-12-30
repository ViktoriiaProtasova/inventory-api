import type { Express } from "express";
import request from "supertest";
import { expect, it } from "vitest";
import {
  createAppWithSession,
  createStorekeeper,
  logIn,
  logInAsSecondAdmin,
} from "../auth/test-login.ts";
import { startRequest } from "../http/test-request.ts";

const VALID = { sku: "ab-1", name: "Green tea", unit: "g" };
const GREEN_TEA = { id: 1, sku: "AB-1", name: "Green tea", unit: "g" };

function createProduct(app: Express, cookie: string, body?: object) {
  return request(app).post("/products").set("Cookie", cookie).send(body);
}

function get(app: Express, cookie: string, path: string) {
  return request(app).get(path).set("Cookie", cookie);
}

/** Creates the application with admin olena and storekeeper taras, logged in. */
async function createAppWithStorekeeper() {
  const { db, app, cookie: adminCookie } = await createAppWithSession();
  await createStorekeeper(app, adminCookie, "taras");
  const { cookie } = await logIn(app, { username: "taras" });
  return { db, app, adminCookie, cookie };
}

it("creates a product that both roles can see", async () => {
  const { app, adminCookie, cookie } = await createAppWithStorekeeper();

  const created = await createProduct(app, adminCookie, VALID);

  expect(created.status).toBe(201);
  expect(created.body).toEqual(GREEN_TEA);
  for (const viewer of [adminCookie, cookie]) {
    const list = await get(app, viewer, "/products");
    const one = await get(app, viewer, "/products/1");
    expect(list.status).toBe(200);
    expect(list.body).toEqual([GREEN_TEA]);
    expect(one.status).toBe(200);
    expect(one.body).toEqual(GREEN_TEA);
  }
});

it.each([
  ["no body", undefined, ["sku", "name", "unit"]],
  ["an empty object", {}, ["sku", "name", "unit"]],
  ["an empty SKU", { ...VALID, sku: "" }, ["sku"]],
  ["a long SKU", { ...VALID, sku: "a".repeat(33) }, ["sku"]],
  ["a space in the SKU", { ...VALID, sku: "ab 1" }, ["sku"]],
  ["a line break after the SKU", { ...VALID, sku: "ab-1\n" }, ["sku"]],
  ["a non-Latin SKU", { ...VALID, sku: "чай" }, ["sku"]],
  ["a number as SKU", { ...VALID, sku: 123 }, ["sku"]],
  ["an empty name", { ...VALID, name: "" }, ["name"]],
  ["a name of spaces", { ...VALID, name: "   " }, ["name"]],
  ["a long name", { ...VALID, name: "x".repeat(201) }, ["name"]],
  ["null as name", { ...VALID, name: null }, ["name"]],
  ["an unknown unit", { ...VALID, unit: "kg" }, ["unit"]],
  ["a unit in another case", { ...VALID, unit: "PCS" }, ["unit"]],
])("returns 400 that names the fields for %s", async (_name, body, fields) => {
  const { app, cookie } = await createAppWithSession();

  const response = await createProduct(app, cookie, body);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.any(String) },
  });
  const problems: string[] = response.body.error.message.split("; ");
  expect(problems.map((problem) => problem.split(":")[0])).toEqual(fields);
  expect((await get(app, cookie, "/products")).body).toEqual([]);
});

it("returns 400 for invalid JSON", async () => {
  const { app, cookie } = await createAppWithSession();

  const response = await request(app)
    .post("/products")
    .set("Cookie", cookie)
    .set("Content-Type", "application/json")
    .send("{ invalid");

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("BAD_REQUEST");
});

it.each([
  ["the shortest SKU", { sku: "7" }, { sku: "7" }],
  ["the longest SKU", { sku: "a._-".repeat(8) }, { sku: "A._-".repeat(8) }],
  ["the shortest name", { name: "x" }, { name: "x" }],
  ["the longest name", { name: "x".repeat(200) }, { name: "x".repeat(200) }],
  ["200 emoji", { name: "🍵".repeat(200) }, { name: "🍵".repeat(200) }],
  [
    "spaces around the longest name",
    { name: `  ${"x".repeat(200)}  ` },
    { name: "x".repeat(200) },
  ],
  [
    "any characters in the name",
    { name: "Чай №1; 5%" },
    { name: "Чай №1; 5%" },
  ],
  ["the unit pcs", { unit: "pcs" }, { unit: "pcs" }],
  ["the unit ml", { unit: "ml" }, { unit: "ml" }],
  ["the unit cm", { unit: "cm" }, { unit: "cm" }],
])("accepts %s", async (_name, values, expected) => {
  const { app, cookie } = await createAppWithSession();

  const response = await createProduct(app, cookie, { ...VALID, ...values });

  expect(response.status).toBe(201);
  expect(response.body).toEqual({ ...GREEN_TEA, ...expected });
});

it("returns 409 for a taken SKU in another letter case", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);

  const response = await createProduct(app, cookie, {
    sku: "AB-1",
    name: "Black tea",
    unit: "pcs",
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: { code: "CONFLICT", message: "The SKU is already taken" },
  });
  expect((await get(app, cookie, "/products")).body).toEqual([GREEN_TEA]);
});

it("lists products by id and allows equal names", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, { ...VALID, sku: "b" });
  await createProduct(app, cookie, { ...VALID, sku: "a" });

  const response = await get(app, cookie, "/products");

  expect(response.body).toEqual([
    { ...GREEN_TEA, id: 1, sku: "B" },
    { ...GREEN_TEA, id: 2, sku: "A" },
  ]);
});

it("does not give the id of a deleted product to a new one", async () => {
  const { db, app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  // Not through the API, because it cannot delete products yet.
  db.$client.exec("DELETE FROM products");

  const response = await createProduct(app, cookie, VALID);

  expect(response.body).toEqual({ ...GREEN_TEA, id: 2 });
  expect((await get(app, cookie, "/products/1")).status).toBe(404);
});

it.each(["2", "0", "-1", "1.0", "1abc", "0x1", "%201", "9".repeat(30)])(
  "returns 404 for the id %s",
  async (id) => {
    const { app, cookie } = await createAppWithSession();
    await createProduct(app, cookie, VALID);

    const response = await get(app, cookie, `/products/${id}`);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "NOT_FOUND", message: "Product not found" },
    });
  },
);

it("returns 403 to a storekeeper and creates nothing", async () => {
  const { app, cookie } = await createAppWithStorekeeper();

  const valid = await createProduct(app, cookie, VALID);
  const invalid = await createProduct(app, cookie);

  for (const response of [valid, invalid]) {
    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: "FORBIDDEN", message: "Only an admin can do this" },
    });
  }
  expect((await get(app, cookie, "/products")).body).toEqual([]);
});

it("returns 401 without a session", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);

  const list = await get(app, "", "/products");
  const one = await get(app, "", "/products/1");
  const create = await createProduct(app, "", { ...VALID, sku: "ab-2" });

  expect(list.status).toBe(401);
  expect(one.status).toBe(401);
  expect(create.status).toBe(401);
  expect((await get(app, cookie, "/products")).body).toEqual([GREEN_TEA]);
});

it("creates nothing for an admin deactivated during the request", async () => {
  const { app, cookie: olenaCookie } = await createAppWithSession();
  const petroCookie = await logInAsSecondAdmin(app, olenaCookie);
  const creation = await startRequest(app, "/products", petroCookie, VALID);
  const deactivation = await request(app)
    .post("/employees/2/deactivate")
    .set("Cookie", olenaCookie);
  expect(deactivation.status).toBe(204);

  expect(await creation.finish()).toBe(401);

  expect((await get(app, olenaCookie, "/products")).body).toEqual([]);
});
