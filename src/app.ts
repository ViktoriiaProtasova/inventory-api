import express, { type Express } from "express";
import type { Database } from "./db/database.ts";
import { createHealthRouter } from "./health/health-router.ts";
import { handleError, handleNotFound } from "./http/errors.ts";

export function createApp(db: Database): Express {
  const app = express();

  app.use(express.json());
  app.use(createHealthRouter(db));

  // These two must stay last: they catch what the routes above did not handle.
  app.use(handleNotFound);
  app.use(handleError);

  return app;
}
