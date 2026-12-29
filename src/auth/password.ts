import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

const argon2Async = promisify(argon2);

/** Hashes a password into a PHC string, which holds the parameters and salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await argon2Async("argon2id", {
    message: password,
    nonce: salt,
    memory: MEMORY_KIB,
    passes: PASSES,
    parallelism: PARALLELISM,
    tagLength: KEY_BYTES,
  });
  return formatHash(salt, key);
}

/** Checks a password against a hash made by `hashPassword`. */
export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  const { salt, key, ...parameters } = parseHash(hash);
  const actual = await argon2Async("argon2id", {
    message: password,
    nonce: salt,
    ...parameters,
    tagLength: key.length,
  });
  return timingSafeEqual(actual, key);
}

/**
 * Makes a hash that no known password matches. Verifying against it takes as
 * long as verifying against a real one.
 */
export function createDummyHash(): string {
  return formatHash(randomBytes(SALT_BYTES), randomBytes(KEY_BYTES));
}

function formatHash(salt: Buffer, key: Buffer): string {
  const parameters = `m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}`;
  return `$argon2id$v=19$${parameters}$${encode(salt)}$${encode(key)}`;
}

function parseHash(hash: string) {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(hash);
  if (!match) throw new Error("Unsupported password hash format");
  const [, memory, passes, parallelism, salt = "", key = ""] = match;
  return {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    salt: Buffer.from(salt, "base64"),
    key: Buffer.from(key, "base64"),
  };
}

/** The PHC format uses base64 without padding. */
function encode(bytes: Buffer): string {
  return bytes.toString("base64").replace(/=+$/, "");
}
