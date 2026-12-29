import { z } from "zod";

export const usernameSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9._-]{3,32}$/,
    'must have 3 to 32 characters: Latin letters, digits, ".", "_" and "-"',
  )
  .transform(normalizeUsername);

export const passwordSchema = z.string().refine((password) => {
  // Counts characters, not UTF-16 units: an emoji is one character.
  const { length } = [...password];
  return length >= 12 && length <= 128;
}, "must have 12 to 128 characters");

/** Gives the stored form of a username, which ignores letter case. */
export function normalizeUsername(username: string): string {
  return username.toLowerCase();
}
