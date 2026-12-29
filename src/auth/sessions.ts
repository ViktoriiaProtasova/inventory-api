import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, sessions } from "../db/schema.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type CurrentEmployee = NonNullable<
  ReturnType<typeof findSessionEmployee>
>;

/** Starts a session and returns its token, which is not stored anywhere. */
export function createSession(db: Database, employeeId: number): string {
  const token = randomBytes(32).toString("base64url");
  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      employeeId,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    })
    .run();
  return token;
}

/**
 * Finds the employee whose session the token belongs to. The session must not
 * be expired, and the employee must be active.
 */
export function findSessionEmployee(db: Database, token: string) {
  return db
    .select({
      id: employees.id,
      username: employees.username,
      role: employees.role,
      active: employees.active,
    })
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
        eq(employees.active, true),
      ),
    )
    .get();
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
