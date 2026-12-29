import { and, eq } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees } from "../db/schema.ts";

// The columns that a response may contain. Never add the password hash.
const publicColumns = {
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
      const actingAdmin = tx
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            eq(employees.id, actingEmployeeId),
            eq(employees.role, "admin"),
            eq(employees.active, true),
          ),
        )
        .get();
      if (!actingAdmin) return "not-active-admin";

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
