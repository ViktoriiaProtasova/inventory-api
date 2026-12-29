import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, sessions } from "../db/schema.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type CurrentEmployee = NonNullable<
  ReturnType<typeof findSessionEmployee>
>;

/**
 * Starts a session and returns its token, which is not stored anywhere. Deletes
 * the session of `replacedToken`, the previous one on the same device, and all
 * expired sessions: there is no background cleanup.
 */
export function createSession(
  db: Database,
  employeeId: number,
  replacedToken?: string,
): string {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.transaction((tx) => {
    tx.delete(sessions)
      .where(lte(sessions.expiresAt, new Date(now)))
      .run();
    if (replacedToken !== undefined) {
      tx.delete(sessions)
        .where(eq(sessions.tokenHash, hashToken(replacedToken)))
        .run();
    }
    tx.insert(sessions)
      .values({
        tokenHash: hashToken(token),
        employeeId,
        expiresAt: new Date(now + SESSION_LIFETIME_MS),
      })
      .run();
  });
  return token;
}

/** Ends the session that the token belongs to, if there is one. */
export function deleteSession(db: Database, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .run();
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
