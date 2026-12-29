import express, { type Express } from "express";
import { createAuthRouter } from "./auth/auth-router.ts";
import type { Config } from "./config.ts";
import type { Database } from "./db/database.ts";
import { createHealthRouter } from "./health/health-router.ts";
import { handleError, handleNotFound } from "./http/errors.ts";

export function createApp(
  db: Database,
  { nodeEnv }: Pick<Config, "nodeEnv">,
): Express {
  const app = express();
  app.disable("x-powered-by");

  app.use(express.json());
  app.use(createHealthRouter(db));
  app.use(createAuthRouter(db, { secureCookies: nodeEnv === "production" }));

  // These two must stay last: they catch what the routes above did not handle.
  app.use(handleNotFound);
  app.use(handleError);

  return app;
}
