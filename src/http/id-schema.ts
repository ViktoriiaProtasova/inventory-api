import { z } from "zod";

/**
 * Validates an `id` from the path. Accepts only digits, because `Number` also
 * accepts forms such as "0x2" and "2.0".
 */
export const idSchema = z.string().regex(/^\d+$/).transform(Number);
