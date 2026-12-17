import { createHash } from "node:crypto";

const roles = ["parent", "adult-learner", "teacher"];
const allowedModes = ["student", "finance"];
const emailPattern = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function singleField(form: FormData, name: string) {
  const values = form.getAll(name);
  return values.length === 1 && typeof values[0] === "string" ? values[0] : null;
}

export function validateSignup(form: FormData) {
  if (form.has("website") && singleField(form, "website") !== "") return { error: "honeypot" } as const;

  const email = singleField(form, "email")?.trim().toLowerCase();
  if (!email || email.length > 254 || email.indexOf("@") > 64 || !emailPattern.test(email)) {
    return { error: "invalid_email" } as const;
  }

  const role = singleField(form, "role");
  if (role === null || !roles.includes(role)) return { error: "invalid_role" } as const;

  const modes = form.getAll("modes");
  if (modes.length < 1 || modes.length > allowedModes.length || new Set(modes).size !== modes.length ||
      !modes.every((mode): mode is string => typeof mode === "string" && allowedModes.includes(mode))) {
    return { error: "invalid_modes" } as const;
  }

  if (singleField(form, "adult") !== "yes") return { error: "adult_required" } as const;
  if (singleField(form, "consent") !== "yes") return { error: "consent_required" } as const;
  return { email, role, modes };
}

function redisResult(reply: unknown) {
  if (typeof reply !== "object" || reply === null || !("result" in reply) || "error" in reply) {
    throw new Error("store_unavailable");
  }
  return reply.result;
}

export function waitlistStore(requestSignal: AbortSignal) {
  const baseUrl = process.env.KV_REST_API_URL?.trim();
  const token = process.env.KV_REST_API_TOKEN?.trim();
  if (!baseUrl || !token) throw new Error("store_unavailable");

  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || url.search || url.hash || url.username || url.password) {
    throw new Error("store_unavailable");
  }
  const endpoint = url.href.replace(/\/+$/, "");

  async function command(path: string, body: string[] | string[][]): Promise<unknown> {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(5_000)]);
    const response = await fetch(endpoint + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok) throw new Error("store_unavailable");
    const reply: unknown = await response.json();
    signal.throwIfAborted();
    return reply;
  }

  return {
    async countAttempt(ip: string, now: Date) {
      const hash = createHash("sha256").update(ip).digest("hex");
      const day = now.toISOString().slice(0, 10);
      const key = `waitlist:count:${day}:${hash}`;
      const reply = await command("/multi-exec", [
        ["INCR", key],
        ["EXPIRE", key, "86400", "NX"],
      ]);
      if (!Array.isArray(reply) || reply.length !== 2) throw new Error("store_unavailable");
      const [count, expired] = reply.map(redisResult);
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 ||
          (expired !== 1 && (expired !== 0 || count === 1))) throw new Error("store_unavailable");
      return count;
    },
    async save(email: string, signup: { role: string; modes: string[]; consentAt: string }) {
      const result = redisResult(await command("", ["SET", `waitlist:${email}`, JSON.stringify(signup), "NX"]));
      if (result !== "OK" && result !== null) throw new Error("store_unavailable");
    },
  };
}
