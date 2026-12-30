import { eq } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import { expect, it } from "vitest";
import {
  createAppWithSession,
  createAppWithStorekeeper,
  logInAsSecondAdmin,
} from "../auth/test-login.ts";
import { employees } from "../db/schema.ts";
import { startRequest } from "../http/test-request.ts";

const VALID = { sku: "ab-1", name: "Green tea", unit: "g" };
const GREEN_TEA = {
  id: 1,
  sku: "AB-1",
  name: "Green tea",
  unit: "g",
  minimumStock: null,
  stockBalance: 0,
  needsReorder: false,
};

function createProduct(app: Express, cookie: string, body?: object) {
  return request(app).post("/products").set("Cookie", cookie).send(body);
}

function changeProduct(
  app: Express,
  cookie: string,
  body?: object,
  id: number | string = 1,
) {
  return request(app).patch(`/products/${id}`).set("Cookie", cookie).send(body);
}

function deleteProduct(app: Express, cookie: string, id: number | string = 1) {
  return request(app).delete(`/products/${id}`).set("Cookie", cookie);
}

function recordReceipt(app: Express, cookie: string, id = 1) {
  return request(app)
    .post(`/products/${id}/receipts`)
    .set("Cookie", cookie)
    .send({ quantity: 10 });
}

function get(app: Express, cookie: string, path: string) {
  return request(app).get(path).set("Cookie", cookie);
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
  ["0 as minimum stock", { ...VALID, minimumStock: 0 }, ["minimumStock"]],
  [
    "a negative minimum stock",
    { ...VALID, minimumStock: -1 },
    ["minimumStock"],
  ],
  [
    "a fractional minimum stock",
    { ...VALID, minimumStock: 1.5 },
    ["minimumStock"],
  ],
  [
    "a minimum stock below 1",
    { ...VALID, minimumStock: 0.5 },
    ["minimumStock"],
  ],
  [
    "a string as minimum stock",
    { ...VALID, minimumStock: "5" },
    ["minimumStock"],
  ],
  [
    "a huge minimum stock",
    { ...VALID, minimumStock: 2 ** 53 },
    ["minimumStock"],
  ],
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

it.each([
  ["marks a new product with the lowest minimum stock", 1, true],
  ["marks a new product with a high minimum stock", 10_000_000, true],
  ["does not mark a new product with null as minimum stock", null, false],
])("%s", async (_name, minimumStock, needsReorder) => {
  const { app, cookie } = await createAppWithSession();
  const expected = { ...GREEN_TEA, minimumStock, needsReorder };

  const response = await createProduct(app, cookie, { ...VALID, minimumStock });

  expect(response.status).toBe(201);
  expect(response.body).toEqual(expected);
  expect((await get(app, cookie, "/products")).body).toEqual([expected]);
  expect((await get(app, cookie, "/products/1")).body).toEqual(expected);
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
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await deleteProduct(app, cookie);

  // The SKU of the deleted product can be used again.
  const response = await createProduct(app, cookie, VALID);

  expect(response.status).toBe(201);
  expect(response.body).toEqual({ ...GREEN_TEA, id: 2 });
  expect((await get(app, cookie, "/products/1")).status).toBe(404);
  expect((await recordReceipt(app, cookie, 1)).status).toBe(404);
  const product = await get(app, cookie, "/products/2");
  expect(product.body.stockBalance).toBe(0);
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

it.each([
  ["the SKU", { sku: "cd-2" }, { sku: "CD-2" }],
  ["the name", { name: "  Black tea " }, { name: "Black tea" }],
  ["the unit", { unit: "pcs" }, { unit: "pcs" }],
  [
    "all fields and ignores unknown ones",
    { id: 7, sku: "cd-2", name: "Black tea", unit: "pcs", stockBalance: 5 },
    { sku: "CD-2", name: "Black tea", unit: "pcs" },
  ],
])("changes %s", async (_name, body, expected) => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await createProduct(app, cookie, { ...VALID, sku: "other" });

  const response = await changeProduct(app, cookie, body);

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ ...GREEN_TEA, ...expected });
  expect((await get(app, cookie, "/products")).body).toEqual([
    { ...GREEN_TEA, ...expected },
    { ...GREEN_TEA, id: 2, sku: "OTHER" },
  ]);
});

it.each([
  [
    "no body",
    undefined,
    "must have at least one of: sku, name, unit, minimumStock",
  ],
  [
    "an empty object",
    {},
    "must have at least one of: sku, name, unit, minimumStock",
  ],
  [
    "only unknown fields",
    { stockBalance: 5 },
    "must have at least one of: sku, name, unit, minimumStock",
  ],
  [
    "an invalid SKU next to a valid name",
    { sku: "ab 1", name: "Black tea" },
    expect.stringMatching(/^sku: /),
  ],
  ["a name of spaces", { name: "   " }, expect.stringMatching(/^name: /)],
  ["null as name", { name: null }, expect.stringMatching(/^name: /)],
  ["an unknown unit", { unit: "kg" }, expect.stringMatching(/^unit: /)],
  [
    "0 as minimum stock",
    { minimumStock: 0 },
    "minimumStock: must be an integer of 1 or more, or null",
  ],
  [
    "a string as minimum stock",
    { minimumStock: "5" },
    "minimumStock: must be an integer of 1 or more, or null",
  ],
])("returns 400 and changes nothing for %s", async (_name, body, message) => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);

  const response = await changeProduct(app, cookie, body);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ error: { code: "BAD_REQUEST", message } });
  expect((await get(app, cookie, "/products/1")).body).toEqual(GREEN_TEA);
});

it.each(["2", "0", "-1", "1.0", "1abc", "9".repeat(30)])(
  "returns 404 for a change of the id %s",
  async (id) => {
    const { app, cookie } = await createAppWithSession();
    await createProduct(app, cookie, VALID);

    const response = await changeProduct(app, cookie, { name: "x" }, id);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "NOT_FOUND", message: "Product not found" },
    });
    expect((await get(app, cookie, "/products")).body).toEqual([GREEN_TEA]);
  },
);

it("returns 409 for a change to a taken SKU in another letter case", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await createProduct(app, cookie, { ...VALID, sku: "cd-2" });

  const response = await changeProduct(app, cookie, {
    sku: "Cd-2",
    name: "Black tea",
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: { code: "CONFLICT", message: "The SKU is already taken" },
  });
  expect((await get(app, cookie, "/products/1")).body).toEqual(GREEN_TEA);
});

it.each(["AB-1", "ab-1", "Ab-1"])(
  "accepts the product's own SKU sent as %s",
  async (sku) => {
    const { app, cookie } = await createAppWithSession();
    await createProduct(app, cookie, VALID);

    const response = await changeProduct(app, cookie, {
      sku,
      name: "Black tea",
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...GREEN_TEA, name: "Black tea" });
  },
);

it("changes the SKU and name of a product with movements and keeps the history", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await recordReceipt(app, cookie);
  const before = await get(app, cookie, "/products/1/movements");
  const expected = {
    ...GREEN_TEA,
    sku: "CD-2",
    name: "Black tea",
    stockBalance: 10,
  };

  // The current unit is allowed too.
  const response = await changeProduct(app, cookie, {
    sku: "cd-2",
    name: "Black tea",
    unit: "g",
  });

  expect(response.status).toBe(200);
  expect(response.body).toEqual(expected);
  expect((await get(app, cookie, "/products/1")).body).toEqual(expected);
  const after = await get(app, cookie, "/products/1/movements");
  expect(after.body).toHaveLength(1);
  expect(after.body).toEqual(before.body);
});

it("marks a product only while its stock balance is below the minimum stock", async () => {
  const { app, adminCookie, cookie } = await createAppWithStorekeeper();
  await createProduct(app, adminCookie, { ...VALID, minimumStock: 10 });
  const getNeedsReorder = async () => {
    const one = await get(app, cookie, "/products/1");
    const list = await get(app, cookie, "/products");
    expect(list.body).toEqual([one.body]);
    return one.body.needsReorder;
  };

  expect(await getNeedsReorder()).toBe(true);
  await recordReceipt(app, cookie);
  expect(await getNeedsReorder()).toBe(false);
  const writeOff = await request(app)
    .post("/products/1/write-offs")
    .set("Cookie", cookie)
    .send({ quantity: 1 });
  expect(writeOff.status).toBe(201);
  expect(await getNeedsReorder()).toBe(true);
  await recordReceipt(app, cookie);
  expect(await getNeedsReorder()).toBe(false);
});

it("recalculates needsReorder when the minimum stock changes", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await recordReceipt(app, cookie);

  for (const [minimumStock, needsReorder] of [
    [11, true],
    [10, false],
    [12, true],
    [null, false],
  ] as const) {
    const expected = {
      ...GREEN_TEA,
      minimumStock,
      stockBalance: 10,
      needsReorder,
    };

    const response = await changeProduct(app, cookie, { minimumStock });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(expected);
    expect((await get(app, cookie, "/products/1")).body).toEqual(expected);
  }
});

it.each([
  ["the name", { name: "Black tea" }],
  ["the unit, without converting it", { unit: "pcs" }],
])("keeps the minimum stock after a change of only %s", async (_name, body) => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, { ...VALID, minimumStock: 5 });
  const expected = {
    ...GREEN_TEA,
    ...body,
    minimumStock: 5,
    needsReorder: true,
  };

  const response = await changeProduct(app, cookie, body);

  expect(response.status).toBe(200);
  expect(response.body).toEqual(expected);
  expect((await get(app, cookie, "/products/1")).body).toEqual(expected);
});

it("returns 400 for an empty change and keeps the minimum stock", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, { ...VALID, minimumStock: 5 });

  const response = await changeProduct(app, cookie, {});

  expect(response.status).toBe(400);
  expect((await get(app, cookie, "/products/1")).body).toEqual({
    ...GREEN_TEA,
    minimumStock: 5,
    needsReorder: true,
  });
});

it("returns 409 for another unit of a product with movements, even at a stock balance of 0", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await recordReceipt(app, cookie);
  const writeOff = await request(app)
    .post("/products/1/write-offs")
    .set("Cookie", cookie)
    .send({ quantity: 10 });
  expect(writeOff.status).toBe(201);

  const response = await changeProduct(app, cookie, {
    sku: "cd-2",
    name: "Black tea",
    unit: "pcs",
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "CONFLICT",
      message: "The unit cannot change because the product has movements",
    },
  });
  expect((await get(app, cookie, "/products/1")).body).toEqual(GREEN_TEA);
});

it("deletes only the given product when it has no movements", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await createProduct(app, cookie, { ...VALID, sku: "cd-2" });

  const response = await deleteProduct(app, cookie);

  expect(response.status).toBe(204);
  expect(response.text).toBe("");
  expect((await get(app, cookie, "/products")).body).toEqual([
    { ...GREEN_TEA, id: 2, sku: "CD-2" },
  ]);
  expect((await get(app, cookie, "/products/1")).status).toBe(404);
  expect((await deleteProduct(app, cookie)).status).toBe(404);
});

it("returns 409 for the deletion of a product with movements", async () => {
  const { app, cookie } = await createAppWithSession();
  await createProduct(app, cookie, VALID);
  await recordReceipt(app, cookie);

  const response = await deleteProduct(app, cookie);

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "CONFLICT",
      message: "The product cannot be deleted because it has movements",
    },
  });
  expect((await get(app, cookie, "/products/1")).body).toEqual({
    ...GREEN_TEA,
    stockBalance: 10,
  });
  const history = await get(app, cookie, "/products/1/movements");
  expect(history.body).toHaveLength(1);
});

it.each(["2", "0", "-1", "1.0", "1abc", "9".repeat(30)])(
  "returns 404 for the deletion of the id %s",
  async (id) => {
    const { app, cookie } = await createAppWithSession();
    await createProduct(app, cookie, VALID);

    const response = await deleteProduct(app, cookie, id);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "NOT_FOUND", message: "Product not found" },
    });
    expect((await get(app, cookie, "/products")).body).toEqual([GREEN_TEA]);
  },
);

it("changes and deletes nothing for a storekeeper or without a session", async () => {
  const { app, adminCookie, cookie } = await createAppWithStorekeeper();
  await createProduct(app, adminCookie, VALID);

  for (const [sender, status] of [
    [cookie, 403],
    ["", 401],
  ] as const) {
    const change = await changeProduct(app, sender, { name: "Black tea" });
    const deletion = await deleteProduct(app, sender);
    expect(change.status).toBe(status);
    expect(deletion.status).toBe(status);
  }

  const list = await get(app, adminCookie, "/products");
  expect(list.body).toEqual([GREEN_TEA]);
});

it.each(["PATCH", "DELETE"] as const)(
  "does not carry out a %s by an admin who loses access during the request",
  async (method) => {
    const { db, app, cookie: olenaCookie } = await createAppWithSession();
    const petroCookie = await logInAsSecondAdmin(app, olenaCookie);
    await createProduct(app, olenaCookie, VALID);
    const body = { name: "Black tea" };
    const path = "/products/1";
    const byPetro = await startRequest(app, path, petroCookie, body, method);
    const byOlena = await startRequest(app, path, olenaCookie, body, method);
    const deactivation = await request(app)
      .post("/employees/2/deactivate")
      .set("Cookie", olenaCookie);
    expect(deactivation.status).toBe(204);
    // No endpoint changes a role, so the test does it in the database.
    db.update(employees)
      .set({ role: "storekeeper" })
      .where(eq(employees.id, 1))
      .run();

    expect(await byPetro.finish()).toBe(401);
    expect(await byOlena.finish()).toBe(401);

    const list = await get(app, olenaCookie, "/products");
    expect(list.body).toEqual([GREEN_TEA]);
  },
);
