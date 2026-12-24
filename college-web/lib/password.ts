import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** One at a time: each takes 32 MB, and a small server must not fall over when someone guesses passwords. */
async function stretch(password: string, salt: Buffer): Promise<Buffer> {
  if (waiting >= 20) throw new Error("busy");
  waiting++;
  const mine = line.then(() => new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFKC"), salt, 32, COST, (error, key) => error ? reject(error) : resolve(key))));
  line = mine.catch(() => undefined);
  try { return await mine; } finally { waiting--; }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await stretch(password, salt)).toString("base64")}`;
}

const NOBODY = `${randomBytes(16).toString("base64")}.${randomBytes(32).toString("base64")}`;

/** An unknown name takes as long as a wrong password, so names cannot be tried out. */
export async function samePassword(password: string, saved: string | undefined): Promise<boolean> {
  const [salt, key] = (saved ?? NOBODY).split(".").map(part => Buffer.from(part, "base64"));
  return timingSafeEqual(await stretch(password, salt!), key!) && saved !== undefined;
}
