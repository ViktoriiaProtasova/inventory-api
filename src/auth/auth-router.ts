import { and, eq } from "drizzle-orm";
import express, { type CookieOptions, Router } from "express";
import { z } from "zod";
import type { Database } from "../db/database.ts";
import { employees } from "../db/schema.ts";
import { describeProblems } from "../describe-problems.ts";
import { normalizeUsername } from "../employees/credentials.ts";
import { sendError } from "../http/errors.ts";
import { createDummyHash, verifyPassword } from "./password.ts";
import { getCurrentEmployee, readSessionToken } from "./require-session.ts";
import {
  createSession,
  deleteSession,
  SESSION_LIFETIME_MS,
} from "./sessions.ts";

// The rules for new employees do not apply here: breaking them is a 401.
const loginSchema = z.object({
  username: z.string("must be a string"),
  password: z.string("must be a string"),
});

interface AuthRouterOptions {
  secureCookies: boolean;
}

/** Login is public, so it parses its own body. */
export function createLoginRouter(
  db: Database,
  { secureCookies }: AuthRouterOptions,
): Router {
  const router = Router();
  const dummyHash = createDummyHash();

  router.post("/auth/login", express.json(), async (req, res) => {
    const body = loginSchema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const employee = db
      .select({ id: employees.id, passwordHash: employees.passwordHash })
      .from(employees)
      .where(
        and(
          eq(employees.username, normalizeUsername(body.data.username)),
          eq(employees.active, true),
        ),
      )
      .get();
    // Always verify something, so that the response time does not show whether
    // the username exists or the employee is deactivated.
    const passwordMatches = await verifyPassword(
      body.data.password,
      employee?.passwordHash ?? dummyHash,
    );
    // The employee may have been deactivated while the password was verified.
    // Then there is no session either.
    const session =
      employee && passwordMatches
        ? createSession(db, employee.id, readSessionToken(req))
        : undefined;
    if (!session) {
      sendError(res, 401, "Wrong username or password");
      return;
    }

    res.cookie("session", session.token, {
      ...getCookieAttributes(secureCookies),
      maxAge: SESSION_LIFETIME_MS,
    });
    res.json(session.employee);
  });

  return router;
}

/** Must be mounted after `requireSession`. */
export function createAuthRouter(
  db: Database,
  { secureCookies }: AuthRouterOptions,
): Router {
  const router = Router();

  router.get("/auth/me", (_req, res) => {
    res.json(getCurrentEmployee(res));
  });

  router.post("/auth/logout", (req, res) => {
    const token = readSessionToken(req);
    if (token !== undefined) deleteSession(db, token);
    res.clearCookie("session", getCookieAttributes(secureCookies));
    res.status(204).end();
  });

  return router;
}

function getCookieAttributes(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: "lax", secure, path: "/" };
}
