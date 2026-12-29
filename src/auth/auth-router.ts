import { eq } from "drizzle-orm";
import express, { Router } from "express";
import { z } from "zod";
import type { Database } from "../db/database.ts";
import { employees } from "../db/schema.ts";
import { describeProblems } from "../describe-problems.ts";
import { normalizeUsername } from "../employees/credentials.ts";
import { sendError } from "../http/errors.ts";
import { createDummyHash, verifyPassword } from "./password.ts";
import { getCurrentEmployee } from "./require-session.ts";
import { createSession, SESSION_LIFETIME_MS } from "./sessions.ts";

// The rules for new employees do not apply here: breaking them is a 401.
const loginSchema = z.object({
  username: z.string("must be a string"),
  password: z.string("must be a string"),
});

/** Login is public, so it parses its own body. */
export function createLoginRouter(
  db: Database,
  { secureCookies }: { secureCookies: boolean },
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
      .select()
      .from(employees)
      .where(eq(employees.username, normalizeUsername(body.data.username)))
      .get();
    // Always verify something, so that the response time does not show whether
    // the username exists.
    const passwordMatches = await verifyPassword(
      body.data.password,
      employee?.passwordHash ?? dummyHash,
    );
    if (!employee || !passwordMatches) {
      sendError(res, 401, "Wrong username or password");
      return;
    }

    res.cookie("session", createSession(db, employee.id), {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      path: "/",
      maxAge: SESSION_LIFETIME_MS,
    });
    const { id, username, role, active } = employee;
    res.json({ id, username, role, active });
  });

  return router;
}

/** Must be mounted after `requireSession`. */
export function createAuthRouter(): Router {
  const router = Router();

  router.get("/auth/me", (_req, res) => {
    res.json(getCurrentEmployee(res));
  });

  return router;
}
