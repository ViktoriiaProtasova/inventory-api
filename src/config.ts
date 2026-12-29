import { z } from "zod";

const configSchema = z.object({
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
  port: number;
  databasePath: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = configSchema.safeParse(env);

  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  ${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(`Invalid configuration:\n${problems.join("\n")}`);
  }

  return {
    port: result.data.PORT,
    databasePath: result.data.DATABASE_PATH,
  };
}
