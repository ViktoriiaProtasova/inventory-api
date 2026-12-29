import { Router } from "express";
import { z } from "zod";
import { hashPassword } from "../auth/password.ts";
import { requireAdmin } from "../auth/require-admin.ts";
import { getCurrentEmployee } from "../auth/require-session.ts";
import type { Database } from "../db/database.ts";
import { employees } from "../db/schema.ts";
import { describeProblems } from "../describe-problems.ts";
import { sendError } from "../http/errors.ts";
import { passwordSchema, usernameSchema } from "./credentials.ts";
import {
  createEmployee,
  deactivateEmployee,
  listEmployees,
} from "./employees.ts";

const roles = employees.role.enumValues;

const newEmployeeSchema = z.object({
  username: z.string("must be a string").pipe(usernameSchema),
  password: z.string("must be a string").pipe(passwordSchema),
  role: z.enum(roles, `must be one of: ${roles.join(", ")}`),
});

// Only digits: `Number` also accepts forms such as "0x2" and "2.0".
const idSchema = z.string().regex(/^\d+$/).transform(Number);

/** Must be mounted after `requireSession` and the JSON body parser. */
export function createEmployeesRouter(db: Database): Router {
  const router = Router();

  router.get("/employees", requireAdmin, (_req, res) => {
    res.json(listEmployees(db));
  });

  router.post("/employees", requireAdmin, async (req, res) => {
    const body = newEmployeeSchema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const { username, password, role } = body.data;
    // Hashing is asynchronous, so it cannot happen inside the transaction.
    const passwordHash = await hashPassword(password);
    const result = createEmployee(db, getCurrentEmployee(res).id, {
      username,
      passwordHash,
      role,
    });
    if (result === "not-active-admin") {
      sendError(res, 401, "Authentication required");
      return;
    }
    if (result === "username-taken") {
      sendError(res, 409, "The username is already taken");
      return;
    }
    res.status(201).json(result);
  });

  router.post("/employees/:id/deactivate", requireAdmin, (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      sendError(res, 404, "Employee not found");
      return;
    }

    switch (deactivateEmployee(db, getCurrentEmployee(res).id, id.data)) {
      case "not-active-admin":
        sendError(res, 401, "Authentication required");
        return;
      case "self":
        sendError(res, 409, "You cannot deactivate yourself");
        return;
      case "not-found":
        sendError(res, 404, "Employee not found");
        return;
      case undefined:
        res.status(204).end();
    }
  });

  return router;
}
