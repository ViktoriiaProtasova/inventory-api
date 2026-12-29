import { eq } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "../auth/password.ts";
import type { Database } from "../db/database.ts";
import { employees } from "../db/schema.ts";
import { describeProblems } from "../describe-problems.ts";
import { passwordSchema, usernameSchema } from "./credentials.ts";

const variablesSchema = z.object({
  ADMIN_USERNAME: z.string("must be set").pipe(usernameSchema),
  ADMIN_PASSWORD: z.string("must be set").pipe(passwordSchema),
});

/**
 * Creates an admin from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. If any admin
 * exists, changes nothing and does not require the variables.
 *
 * @returns the username of the new admin, or `undefined` if an admin exists.
 */
export async function createFirstAdmin(
  db: Database,
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  // Hashing is asynchronous, so it cannot happen inside the transaction.
  const newAdmin = await prepareAdmin(env);

  // "immediate" takes the write lock before the check, so that a simultaneous
  // run waits and then sees the new admin.
  return db.transaction(
    (tx) => {
      const admin = tx
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.role, "admin"))
        .limit(1)
        .get();
      if (admin) return undefined;

      // Invalid variables matter only now, when there is no admin.
      if (newAdmin instanceof Error) throw newAdmin;

      const created = tx
        .insert(employees)
        .values({ ...newAdmin, role: "admin" })
        .onConflictDoNothing({ target: employees.username })
        .run();
      if (created.changes === 0) {
        throw new Error("ADMIN_USERNAME: is already taken by a storekeeper");
      }
      return newAdmin.username;
    },
    { behavior: "immediate" },
  );
}

async function prepareAdmin(env: NodeJS.ProcessEnv) {
  const { success, data, error } = variablesSchema.safeParse(env);
  if (!success) return new Error(describeProblems(error).join("\n"));

  return {
    username: data.ADMIN_USERNAME,
    passwordHash: await hashPassword(data.ADMIN_PASSWORD),
  };
}
