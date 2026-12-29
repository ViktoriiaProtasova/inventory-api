import type { RequestHandler, Response } from "express";
import type { Database } from "../db/database.ts";
import { sendError } from "../http/errors.ts";
import { type CurrentEmployee, findSessionEmployee } from "./sessions.ts";

declare global {
  namespace Express {
    interface Locals {
      /** Read it with `getCurrentEmployee`. Public endpoints do not have it. */
      employee?: CurrentEmployee;
    }
  }
}

/** Lets a request through only if its cookie belongs to a valid session. */
export function requireSession(db: Database): RequestHandler {
  return (req, res, next) => {
    const token = readSessionToken(req.headers.cookie);
    const employee =
      token === undefined ? undefined : findSessionEmployee(db, token);
    if (!employee) {
      sendError(res, 401, "Authentication required");
      return;
    }
    res.locals.employee = employee;
    next();
  };
}

/** Returns the employee who makes the request to a protected endpoint. */
export function getCurrentEmployee(res: Response): CurrentEmployee {
  const { employee } = res.locals;
  if (!employee) throw new Error("The endpoint is not behind requireSession");
  return employee;
}

function readSessionToken(cookieHeader = ""): string | undefined {
  return /(?:^|;)\s*session=([^;\s]+)/.exec(cookieHeader)?.[1];
}
