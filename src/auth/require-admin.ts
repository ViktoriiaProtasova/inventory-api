import type { RequestHandler } from "express";
import { sendError } from "../http/errors.ts";
import { getCurrentEmployee } from "./require-session.ts";

/** Lets only admins through. Must be mounted after `requireSession`. */
export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (getCurrentEmployee(res).role !== "admin") {
    sendError(res, 403, "Only an admin can do this");
    return;
  }
  next();
};
