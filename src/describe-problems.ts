import type { z } from "zod";

/** Describes each problem as `field: message`. Never includes the value. */
export function describeProblems(error: z.ZodError): string[] {
  return error.issues.map(({ path, message }) =>
    // The path is empty when the whole value is wrong, not one field.
    path.length === 0 ? message : `${path.join(".")}: ${message}`,
  );
}
