import type { Express } from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { createAppWithStorekeeper } from "../auth/test-login.ts";
import { startRequest } from "../http/test-request.ts";

afterEach(() => {
  vi.useRealTimers();
});

const NOW = "2026-12-30T10:15:00.000Z";
const TARAS = { id: 2, username: "taras" };

function get(app: Express, cookie: string, path: string) {
  return request(app).get(path).set("Cookie", cookie);
}

function recordReceipt(
  app: Express,
  cookie: string,
  body?: object,
  id: number | string = 1,
) {
  return request(app)
    .post(`/products/${id}/receipts`)
    .set("Cookie", cookie)
    .send(body);
}

function recordWriteOff(
  app: Express,
  cookie: string,
  body?: object,
  id: number | string = 1,
) {
  return request(app)
    .post(`/products/${id}/write-offs`)
    .set("Cookie", cookie)
    .send(body);
}

async function createProduct(app: Express, cookie: string, sku: string) {
  const response = await request(app)
    .post("/products")
    .set("Cookie", cookie)
    .send({ sku, name: "Green tea", unit: "g" });
  expect(response.status).toBe(201);
}

async function deactivateTaras(app: Express, adminCookie: string) {
  const response = await request(app)
    .post(`/employees/${TARAS.id}/deactivate`)
    .set("Cookie", adminCookie);
  expect(response.status).toBe(204);
}

/** Adds product 1 to the application with admin olena and storekeeper taras. */
async function createAppWithProduct() {
  const context = await createAppWithStorekeeper();
  await createProduct(context.app, context.adminCookie, "ab-1");
  return context;
}

it("adds receipts of both roles to the stock balance", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await createProduct(app, adminCookie, "ab-2");

  const byStorekeeper = await recordReceipt(app, cookie, {
    quantity: 10,
    reason: "Supplier",
  });
  const byAdmin = await recordReceipt(app, adminCookie, { quantity: 5 });

  expect(byStorekeeper.status).toBe(201);
  expect(byStorekeeper.body).toEqual({
    id: 1,
    productId: 1,
    type: "receipt",
    quantity: 10,
    reason: "Supplier",
    createdAt: NOW,
    employee: TARAS,
  });
  expect(byAdmin.status).toBe(201);
  expect(byAdmin.body).toMatchObject({
    id: 2,
    quantity: 5,
    reason: null,
    employee: { id: 1, username: "olena" },
  });
  const one = await get(app, cookie, "/products/1");
  expect(one.body.stockBalance).toBe(15);
  const list = await get(app, cookie, "/products");
  expect(list.body).toMatchObject([
    { id: 1, stockBalance: 15 },
    { id: 2, stockBalance: 0 },
  ]);
});

it("takes write-offs of both roles off the stock balance, down to 0", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await recordReceipt(app, cookie, { quantity: 10 });

  const byStorekeeper = await recordWriteOff(app, cookie, {
    quantity: 4,
    reason: "Damaged",
  });
  const byAdmin = await recordWriteOff(app, adminCookie, { quantity: 6 });

  expect(byStorekeeper.status).toBe(201);
  expect(byStorekeeper.body).toEqual({
    id: 2,
    productId: 1,
    type: "write-off",
    quantity: -4,
    reason: "Damaged",
    createdAt: NOW,
    employee: TARAS,
  });
  expect(byAdmin.status).toBe(201);
  expect(byAdmin.body).toMatchObject({
    id: 3,
    quantity: -6,
    reason: null,
    employee: { id: 1, username: "olena" },
  });
  const product = await get(app, cookie, "/products/1");
  expect(product.body.stockBalance).toBe(0);
  const history = await get(app, cookie, "/products/1/movements");
  expect(history.body).toMatchObject([
    { type: "write-off", quantity: -6 },
    { type: "write-off", quantity: -4 },
    { type: "receipt", quantity: 10 },
  ]);
});

it("returns 409 that names the stock balance for a too large write-off", async () => {
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await createProduct(app, adminCookie, "ab-2");
  await recordReceipt(app, cookie, { quantity: 10 });
  // The stock of another product does not count.
  await recordReceipt(app, cookie, { quantity: 50 }, 2);

  const response = await recordWriteOff(app, cookie, { quantity: 11 });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "CONFLICT",
      message: "Not enough in stock: the stock balance is 10",
    },
  });
  const product = await get(app, cookie, "/products/1");
  expect(product.body.stockBalance).toBe(10);
  const history = await get(app, cookie, "/products/1/movements");
  expect(history.body).toMatchObject([{ type: "receipt", quantity: 10 }]);
});

it.each([
  ["no body", undefined, ["quantity"]],
  ["a zero quantity", { quantity: 0 }, ["quantity"]],
  ["a negative quantity", { quantity: -1 }, ["quantity"]],
  ["a too large quantity", { quantity: 1_000_001 }, ["quantity"]],
  ["a fractional quantity", { quantity: 0.5 }, ["quantity"]],
  ["a quantity as text", { quantity: "10" }, ["quantity"]],
  ["null as quantity", { quantity: null }, ["quantity"]],
  ["a long reason", { quantity: 1, reason: "x".repeat(501) }, ["reason"]],
  ["a number as reason", { quantity: 1, reason: 5 }, ["reason"]],
  ["null as reason", { quantity: 1, reason: null }, ["reason"]],
  ["two wrong fields", { quantity: 0, reason: 5 }, ["quantity", "reason"]],
])("returns 400 that names the fields for %s", async (_name, body, fields) => {
  const { app, cookie } = await createAppWithProduct();

  await recordReceipt(app, cookie, { quantity: 10 });

  for (const record of [recordReceipt, recordWriteOff]) {
    const response = await record(app, cookie, body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: "BAD_REQUEST", message: expect.any(String) },
    });
    const problems: string[] = response.body.error.message.split("; ");
    expect(problems.map((problem) => problem.split(":")[0])).toEqual(fields);
  }
  const product = await get(app, cookie, "/products/1");
  expect(product.body.stockBalance).toBe(10);
});

it.each([
  ["the smallest quantity", { quantity: 1 }, { quantity: 1, reason: null }],
  ["the largest quantity", { quantity: 1_000_000 }, { quantity: 1_000_000 }],
  [
    "the longest reason with spaces around it",
    { quantity: 1, reason: `  ${"x".repeat(500)}  ` },
    { reason: "x".repeat(500) },
  ],
  [
    "500 emoji",
    { quantity: 1, reason: "🍵".repeat(500) },
    { reason: "🍵".repeat(500) },
  ],
  ["an empty reason", { quantity: 1, reason: "" }, { reason: null }],
  ["a reason of spaces", { quantity: 1, reason: "   " }, { reason: null }],
])("accepts %s", async (_name, body, expected) => {
  const { app, cookie } = await createAppWithProduct();

  const receipt = await recordReceipt(app, cookie, body);
  const writeOff = await recordWriteOff(app, cookie, body);

  expect(receipt.status).toBe(201);
  expect(receipt.body).toMatchObject(expected);
  expect(writeOff.status).toBe(201);
  expect(writeOff.body).toMatchObject({
    ...expected,
    quantity: -body.quantity,
  });
});

it("shows the movements of one product to both roles, newest first", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await createProduct(app, adminCookie, "ab-2");
  await recordReceipt(app, cookie, { quantity: 1, reason: "Supplier" });
  await recordReceipt(app, adminCookie, { quantity: 2 });
  await recordReceipt(app, cookie, { quantity: 9 }, 2);
  // An earlier time with a later id: time decides first.
  vi.setSystemTime(new Date("2026-12-30T10:14:59.999Z"));
  await recordReceipt(app, cookie, { quantity: 3 });

  for (const viewer of [adminCookie, cookie]) {
    const response = await get(app, viewer, "/products/1/movements");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        id: 2,
        productId: 1,
        type: "receipt",
        quantity: 2,
        reason: null,
        createdAt: NOW,
        employee: { id: 1, username: "olena" },
      },
      {
        id: 1,
        productId: 1,
        type: "receipt",
        quantity: 1,
        reason: "Supplier",
        createdAt: NOW,
        employee: TARAS,
      },
      {
        id: 4,
        productId: 1,
        type: "receipt",
        quantity: 3,
        reason: null,
        createdAt: "2026-12-30T10:14:59.999Z",
        employee: TARAS,
      },
    ]);
  }
});

it("returns an empty history for a product without movements", async () => {
  const { app, cookie } = await createAppWithProduct();

  const response = await get(app, cookie, "/products/1/movements");

  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
});

it("takes the author from the session, not from the body", async () => {
  const { app, cookie } = await createAppWithProduct();

  const response = await recordReceipt(app, cookie, {
    quantity: 1,
    employeeId: 1,
    employee: { id: 1, username: "olena" },
  });

  expect(response.body.employee).toEqual(TARAS);
  const history = await get(app, cookie, "/products/1/movements");
  expect(history.body).toMatchObject([{ employee: TARAS }]);
});

it("keeps the author of movements after they are deactivated", async () => {
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await recordReceipt(app, cookie, { quantity: 1 });

  await deactivateTaras(app, adminCookie);

  const history = await get(app, adminCookie, "/products/1/movements");
  expect(history.body).toMatchObject([{ quantity: 1, employee: TARAS }]);
});

it.each(["2", "0", "-1", "1.0", "1abc", "0x1", "%201", "9".repeat(30)])(
  "returns 404 for the product id %s",
  async (id) => {
    const { app, cookie } = await createAppWithProduct();

    const receipt = await recordReceipt(app, cookie, { quantity: 1 }, id);
    const writeOff = await recordWriteOff(app, cookie, { quantity: 1 }, id);
    const history = await get(app, cookie, `/products/${id}/movements`);

    for (const response of [receipt, writeOff, history]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: "NOT_FOUND", message: "Product not found" },
      });
    }
  },
);

it("returns 401 without a session and records nothing", async () => {
  const { app, cookie } = await createAppWithProduct();
  await recordReceipt(app, cookie, { quantity: 10 });

  const receipt = await recordReceipt(app, "", { quantity: 1 });
  const writeOff = await recordWriteOff(app, "", { quantity: 1 });
  const history = await get(app, "", "/products/1/movements");

  expect(receipt.status).toBe(401);
  expect(writeOff.status).toBe(401);
  expect(history.status).toBe(401);
  const recorded = await get(app, cookie, "/products/1/movements");
  expect(recorded.body).toMatchObject([{ id: 1, quantity: 10 }]);
});

it.each(["receipts", "write-offs"])(
  "records nothing in %s for an employee deactivated during the request",
  async (endpoint) => {
    const { app, adminCookie, cookie } = await createAppWithProduct();
    await recordReceipt(app, adminCookie, { quantity: 10 });
    const movement = await startRequest(
      app,
      `/products/1/${endpoint}`,
      cookie,
      { quantity: 1 },
    );
    await deactivateTaras(app, adminCookie);

    expect(await movement.finish()).toBe(401);

    const history = await get(app, adminCookie, "/products/1/movements");
    expect(history.body).toMatchObject([{ id: 1, quantity: 10 }]);
  },
);

it("lets only one of two simultaneous write-offs take the last stock", async () => {
  const { app, adminCookie, cookie } = await createAppWithProduct();
  await recordReceipt(app, cookie, { quantity: 10 });
  const path = "/products/1/write-offs";
  const byAdmin = await startRequest(app, path, adminCookie, { quantity: 6 });
  const byTaras = await startRequest(app, path, cookie, { quantity: 6 });

  const statuses = await Promise.all([byAdmin.finish(), byTaras.finish()]);

  expect(statuses.sort()).toEqual([201, 409]);
  const product = await get(app, cookie, "/products/1");
  expect(product.body.stockBalance).toBe(4);
});

it.each(["put", "patch", "delete"] as const)(
  "has no endpoint to %s a movement",
  async (method) => {
    const { app, adminCookie } = await createAppWithProduct();
    await recordReceipt(app, adminCookie, { quantity: 1 });

    for (const path of ["/products/1/movements/1", "/movements/1"]) {
      const response = await request(app)
        [method](path)
        .set("Cookie", adminCookie)
        .send({ quantity: 2 });
      expect(response.status).toBe(404);
    }

    const history = await get(app, adminCookie, "/products/1/movements");
    expect(history.body).toMatchObject([{ id: 1, quantity: 1 }]);
  },
);
