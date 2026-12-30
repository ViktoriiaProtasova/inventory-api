import { and, eq } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, sessions } from "../db/schema.ts";

/** The columns that a response may contain. Never add the password hash. */
export const publicColumns = {
  id: employees.id,
  username: employees.username,
  role: employees.role,
  active: employees.active,
};

type NewEmployee = Pick<
  typeof employees.$inferInsert,
  "username" | "passwordHash" | "role"
>;

/** Lists all employees, including deactivated ones. */
export function listEmployees(db: Database) {
  return db.select(publicColumns).from(employees).orderBy(employees.id).all();
}

/**
 * Creates an employee on behalf of `actingEmployeeId`.
 *
 * @returns the new employee, or the reason why nothing was created. The acting
 * employee may have lost access while the password was being hashed.
 */
export function createEmployee(
  db: Database,
  actingEmployeeId: number,
  newEmployee: NewEmployee,
) {
  // "immediate" takes the write lock before the check, so that no other process
  // can deactivate the acting employee between the check and the insert.
  return db.transaction(
    (tx) => {
      if (!isActiveAdmin(tx, actingEmployeeId)) return "not-active-admin";

      const [created] = tx
        .insert(employees)
        .values(newEmployee)
        .onConflictDoNothing({ target: employees.username })
        .returning(publicColumns)
        .all();
      return created ?? "username-taken";
    },
    { behavior: "immediate" },
  );
}

/**
 * Deactivates an employee on behalf of `actingEmployeeId` and ends all their
 * sessions. Does nothing if they are already deactivated.
 *
 * @returns the reason why nothing was changed, or `undefined` on success.
 */
export function deactivateEmployee(
  db: Database,
  actingEmployeeId: number,
  id: number,
) {
  // "immediate" makes simultaneous deactivations wait for each other, so that
  // two admins cannot deactivate each other.
  return db.transaction(
    (tx) => {
      if (!isActiveAdmin(tx, actingEmployeeId)) return "not-active-admin";
      if (id === actingEmployeeId) return "self";

      const { changes } = tx
        .update(employees)
        .set({ active: false })
        .where(eq(employees.id, id))
        .run();
      if (changes === 0) return "not-found";

      tx.delete(sessions).where(eq(sessions.employeeId, id)).run();
      return undefined;
    },
    { behavior: "immediate" },
  );
}

/**
 * Finds an acting employee if they are still active. Call it in the same
 * "immediate" transaction as the change that it protects.
 */
export function findActiveEmployee(db: Pick<Database, "select">, id: number) {
  return db
    .select(publicColumns)
    .from(employees)
    .where(and(eq(employees.id, id), eq(employees.active, true)))
    .get();
}

/**
 * Checks that an acting employee is still an active admin. Call it in the same
 * "immediate" transaction as the change that it protects.
 */
export function isActiveAdmin(
  db: Pick<Database, "select">,
  id: number,
): boolean {
  return findActiveEmployee(db, id)?.role === "admin";
}
