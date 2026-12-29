import { once } from "node:events";
import { request as httpRequest, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { verifyPassword } from "../auth/password.ts";
import {
  createAppWithSession,
  createStorekeeper,
  getMeStatus,
  logIn,
  PASSWORD,
} from "../auth/test-login.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

// Keeps the real functions. A test can only pause the login while it verifies
// the password.
vi.mock("../auth/password.ts", { spy: true });

const OLENA = { id: 1, username: "olena", role: "admin", active: true };
const TARAS = { id: 2, username: "taras", role: "storekeeper", active: true };

function deactivate(app: Express, cookie: string, id: number | string) {
  return request(app).post(`/employees/${id}/deactivate`).set("Cookie", cookie);
}

async function listEmployees(app: Express, cookie: string) {
  const response = await request(app).get("/employees").set("Cookie", cookie);
  return response.body;
}

/** Creates the application with admin olena and storekeeper taras, logged in. */
async function createAppWithStorekeeper() {
  const { app, cookie: adminCookie } = await createAppWithSession();
  await createStorekeeper(app, adminCookie, "taras");
  const { cookie } = await logIn(app, { username: "taras" });
  return { app, adminCookie, cookie };
}

it("ends all sessions of the employee but keeps them on record", async () => {
  const { app, adminCookie, cookie } = await createAppWithStorekeeper();
  const otherDevice = await logIn(app, { username: "taras" });

  const response = await deactivate(app, adminCookie, TARAS.id);

  expect(response.status).toBe(204);
  expect(await getMeStatus(app, cookie)).toBe(401);
  expect(await getMeStatus(app, otherDevice.cookie)).toBe(401);
  expect(await getMeStatus(app, adminCookie)).toBe(200);
  expect(await listEmployees(app, adminCookie)).toEqual([
    OLENA,
    { ...TARAS, active: false },
  ]);
});

it("deletes the sessions from the database", async () => {
  const { db, app, cookie } = await createAppWithSession();
  await createStorekeeper(app, cookie, "taras");
  await logIn(app, { username: "taras" });

  await deactivate(app, cookie, TARAS.id);

  // Through the API, a kept session of a deactivated employee looks the same.
  const owners = db.$client.prepare("SELECT employee_id FROM sessions").all();
  expect(owners).toEqual([{ employee_id: OLENA.id }]);
});

it("keeps the employee active when their sessions cannot be deleted", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { db, app, cookie } = await createAppWithSession();
  await createStorekeeper(app, cookie, "taras");
  await logIn(app, { username: "taras" });
  db.$client.exec(`
    CREATE TRIGGER fail_delete BEFORE DELETE ON sessions
    BEGIN SELECT RAISE(ABORT, 'forced failure'); END
  `);

  const response = await deactivate(app, cookie, TARAS.id);

  expect(response.status).toBe(500);
  expect(await listEmployees(app, cookie)).toEqual([OLENA, TARAS]);
});

it("returns 204 for an employee who is already deactivated", async () => {
  const { app, adminCookie } = await createAppWithStorekeeper();
  await deactivate(app, adminCookie, TARAS.id);

  const response = await deactivate(app, adminCookie, TARAS.id);

  expect(response.status).toBe(204);
});

it("keeps the username of a deactivated employee taken", async () => {
  const { app, adminCookie } = await createAppWithStorekeeper();
  await deactivate(app, adminCookie, TARAS.id);

  const response = await request(app)
    .post("/employees")
    .set("Cookie", adminCookie)
    .send({ username: "taras", password: PASSWORD, role: "storekeeper" });

  expect(response.status).toBe(409);
});

it("returns 409 to admins who target themselves", async () => {
  const { app, adminCookie } = await createAppWithStorekeeper();

  const response = await deactivate(app, adminCookie, OLENA.id);

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: { code: "CONFLICT", message: "You cannot deactivate yourself" },
  });
  expect(await getMeStatus(app, adminCookie)).toBe(200);
});

it.each(["3", "0", "-2", "2.0", "2abc", "0x2", "%202", "9".repeat(30)])(
  "returns 404 for the id %s",
  async (id) => {
    const { app, adminCookie } = await createAppWithStorekeeper();

    const response = await deactivate(app, adminCookie, id);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "NOT_FOUND", message: "Employee not found" },
    });
    expect(await listEmployees(app, adminCookie)).toEqual([OLENA, TARAS]);
  },
);

it("returns 403 to a storekeeper and 401 without a session", async () => {
  const { app, adminCookie, cookie } = await createAppWithStorekeeper();

  const asStorekeeper = await deactivate(app, cookie, OLENA.id);
  const withoutSession = await deactivate(app, "", TARAS.id);

  expect(asStorekeeper.status).toBe(403);
  expect(withoutSession.status).toBe(401);
  expect(await listEmployees(app, adminCookie)).toEqual([OLENA, TARAS]);
});

const WRONG_CREDENTIALS = {
  error: { code: "UNAUTHORIZED", message: "Wrong username or password" },
};

it("refuses the login of a deactivated employee like a wrong password", async () => {
  const { app, adminCookie } = await createAppWithStorekeeper();
  await deactivate(app, adminCookie, TARAS.id);

  const response = await request(app)
    .post("/auth/login")
    .send({ username: "taras", password: PASSWORD });

  expect(response.status).toBe(401);
  expect(response.body).toEqual(WRONG_CREDENTIALS);
  expect(response.get("Set-Cookie")).toBeUndefined();
  // The correct password does not match, so it was verified against a dummy.
  const verification = vi.mocked(verifyPassword).mock.results.at(-1);
  expect(await verification?.value).toBe(false);
});

it("starts no session for an employee deactivated during login", async () => {
  const { app, adminCookie } = await createAppWithStorekeeper();
  vi.mocked(verifyPassword).mockImplementationOnce(async () => {
    await deactivate(app, adminCookie, TARAS.id);
    return true;
  });

  const response = await request(app)
    .post("/auth/login")
    .set("Cookie", adminCookie)
    .send({ username: "taras", password: PASSWORD });

  expect(response.status).toBe(401);
  expect(response.body).toEqual(WRONG_CREDENTIALS);
  expect(response.get("Set-Cookie")).toBeUndefined();
  // Like after any failed login, the session of the sent cookie still works.
  expect(await getMeStatus(app, adminCookie)).toBe(200);
});

it("lets only one of two admins deactivate the other", async () => {
  const { app, cookie: olenaCookie } = await createAppWithSession();
  const petroCookie = await logInAsSecondAdmin(app, olenaCookie);
  const byOlena = await startRequest(
    app,
    "/employees/2/deactivate",
    olenaCookie,
  );
  const byPetro = await startRequest(
    app,
    "/employees/1/deactivate",
    petroCookie,
  );

  const statuses = await Promise.all([byOlena.finish(), byPetro.finish()]);

  expect(statuses.sort()).toEqual([204, 401]);
  const meStatuses = [
    await getMeStatus(app, olenaCookie),
    await getMeStatus(app, petroCookie),
  ];
  expect(meStatuses.sort()).toEqual([200, 401]);
});

it("creates nothing for an admin deactivated during the request", async () => {
  const { app, cookie: olenaCookie } = await createAppWithSession();
  const petroCookie = await logInAsSecondAdmin(app, olenaCookie);
  const creation = await startRequest(app, "/employees", petroCookie, {
    username: "taras",
    password: PASSWORD,
    role: "storekeeper",
  });
  await deactivate(app, olenaCookie, 2);

  expect(await creation.finish()).toBe(401);

  expect(await listEmployees(app, olenaCookie)).toEqual([
    OLENA,
    { id: 2, username: "petro", role: "admin", active: false },
  ]);
});

async function logInAsSecondAdmin(app: Express, cookie: string) {
  const response = await request(app)
    .post("/employees")
    .set("Cookie", cookie)
    .send({ username: "petro", password: PASSWORD, role: "admin" });
  expect(response.status).toBe(201);
  return (await logIn(app, { username: "petro" })).cookie;
}

/**
 * Sends a POST request without its body and waits until the session check has
 * let it through. `finish` sends the body and returns the response status.
 */
async function startRequest(
  app: Express,
  path: string,
  cookie: string,
  body: object = {},
) {
  const server = app.listen(0, "127.0.0.1");
  onTestFinished(() => {
    server.close();
  });
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const content = JSON.stringify(body);
  const req = httpRequest({
    host: "127.0.0.1",
    port,
    path,
    method: "POST",
    agent: false,
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(content),
      Expect: "100-continue",
    },
  });
  req.flushHeaders();
  // Node.js sends "100 Continue" and then runs the application synchronously up
  // to the body parser, which waits for the body.
  await once(req, "continue");
  return {
    async finish() {
      const response = once(req, "response");
      req.end(content);
      const [message] = (await response) as [IncomingMessage];
      message.resume();
      return message.statusCode;
    },
  };
}
