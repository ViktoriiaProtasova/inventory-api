import express, { type Express } from "express";
import { createAuthRouter, createLoginRouter } from "./auth/auth-router.ts";
import { requireSession } from "./auth/require-session.ts";
import type { Config } from "./config.ts";
import type { Database } from "./db/database.ts";
import { createEmployeesRouter } from "./employees/employees-router.ts";
import { createHealthRouter } from "./health/health-router.ts";
import { handleError, handleNotFound } from "./http/errors.ts";
import { createMovementsRouter } from "./movements/movements-router.ts";
import { createProductsRouter } from "./products/products-router.ts";

export function createApp(
  db: Database,
  { nodeEnv }: Pick<Config, "nodeEnv">,
): Express {
  const app = express();
  app.disable("x-powered-by");
  const authOptions = { secureCookies: nodeEnv === "production" };

  // Express routers answer OPTIONS themselves, also the public ones below.
  app.options("/{*path}", requireSession(db));

  // Public endpoints. Everything after `requireSession` needs a session.
  app.use(createHealthRouter(db));
  app.use(createLoginRouter(db, authOptions));

  // Before the body parser, so that bodies from strangers are not parsed.
  app.use(requireSession(db));
  app.use(express.json());
  app.use(createAuthRouter(db, authOptions));
  app.use(createEmployeesRouter(db));
  app.use(createProductsRouter(db));
  app.use(createMovementsRouter(db));

  // These two must stay last: they catch what the routes above did not handle.
  app.use(handleNotFound);
  app.use(handleError);

  return app;
}
