import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, sessions } from "../db/schema.ts";
import { publicColumns } from "../employees/employees.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type CurrentEmployee = NonNullable<
  ReturnType<typeof findSessionEmployee>
>;

/**
 * Starts a session. Deletes the session of `replacedToken`, the previous one on
 * the same device, and all expired sessions: there is no background cleanup.
 *
 * @returns the employee and the token, which is not stored anywhere, or
 * `undefined` if the employee is not active. Then nothing is changed.
 */
export function createSession(
  db: Database,
  employeeId: number,
  replacedToken?: string,
) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  // "immediate" takes the write lock before the check, so that no other process
  // can deactivate the employee between the check and the insert.
  return db.transaction(
    (tx) => {
      const employee = tx
        .select(publicColumns)
        .from(employees)
        .where(and(eq(employees.id, employeeId), eq(employees.active, true)))
        .get();
      if (!employee) return undefined;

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
      return { employee, token };
    },
    { behavior: "immediate" },
  );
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
    .select(publicColumns)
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
