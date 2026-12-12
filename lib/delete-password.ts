import {createHash, scrypt, timingSafeEqual} from "node:crypto";

export const MIN_DELETE_PASSWORD = 12;
export const MAX_DELETE_PASSWORD = 128;
const PREFIX = "scrypt-v1$";
export function validNewDeletePassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= MIN_DELETE_PASSWORD && value.length <= MAX_DELETE_PASSWORD;
}
function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 32,
    {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024},
    (error, key) => error ? reject(error) : resolve(key)));
}
export async function hashDeletePassword(password: string, salt: string) {
  return PREFIX + (await derive(password, salt)).toString("hex");
}
export async function verifyDeletePassword(password: string, hash: unknown, salt: unknown) {
  if (typeof hash !== "string" || typeof salt !== "string" || !/^[a-f0-9]{32}$/.test(salt)) return false;
  // Pending checkouts and existing posts retain their original credentials.
  const modern = hash.startsWith(PREFIX), encoded = modern ? hash.slice(PREFIX.length) : hash;
  if (!/^[a-f0-9]{64}$/.test(encoded)) return false;
  const actual = modern ? await derive(password, salt) : createHash("sha256").update(`${salt}:${password}`).digest();
  return timingSafeEqual(actual, Buffer.from(encoded, "hex"));
}
