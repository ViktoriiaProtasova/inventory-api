import { z } from "zod";
import { describeProblems } from "./describe-problems.ts";

const NODE_ENVS = ["development", "test", "production"] as const;

const configSchema = z.object({
  NODE_ENV: z
    .enum(NODE_ENVS, `must be one of: ${NODE_ENVS.join(", ")}`)
    .default("development"),
  PORT: z
    .string()
    .regex(/^\d+$/, "must be a whole number")
    .transform(Number)
    .refine((port) => port >= 1 && port <= 65535, "must be from 1 to 65535")
    .default(3000),
  DATABASE_PATH: z
    .string()
    .trim()
    .min(1, "must not be empty")
    .default("./data/inventory.db"),
});

export interface Config {
  nodeEnv: (typeof NODE_ENVS)[number];
  port: number;
  databasePath: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = configSchema.safeParse(env);

  if (!result.success) {
    const problems = describeProblems(result.error);
    throw new Error(`Invalid configuration:\n  ${problems.join("\n  ")}`);
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    databasePath: result.data.DATABASE_PATH,
  };
}
