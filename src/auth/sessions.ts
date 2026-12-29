import { createHash, randomBytes } from "node:crypto";
import type { Database } from "../db/database.ts";
import { sessions } from "../db/schema.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** Starts a session and returns its token, which is not stored anywhere. */
export function createSession(db: Database, employeeId: number): string {
  const token = randomBytes(32).toString("base64url");
  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      employeeId,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    })
    .run();
  return token;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
