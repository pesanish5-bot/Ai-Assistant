const indiaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const takingBreak = { status: 503, error: "Bakshi is taking a break. Please try again later." };

type PilotRequest = "chat" | "report";

function storeUnavailable(mode: PilotRequest) {
  console.error(JSON.stringify({ route: `/api/${mode}`, reason: "pilot_store_unavailable" }));
  return takingBreak;
}

function isResult(entry: unknown): entry is { result: unknown } {
  return typeof entry === "object" && entry !== null && "result" in entry && !("error" in entry);
}

export async function pilotRejection(id: string, requestSignal: AbortSignal, mode: PilotRequest = "chat") {
  const baseUrl = process.env.KV_REST_API_URL?.trim();
  const token = process.env.KV_REST_API_TOKEN?.trim();
  const configuredLimit = process.env.STUDENT_DAILY_LIMIT ?? "30";
  const limit = mode === "chat" ? Number(configuredLimit) : undefined;
  if (!baseUrl || !token || (limit !== undefined &&
      (!/^[0-9]+$/.test(configuredLimit) || limit < 1 || limit > 200))) {
    return storeUnavailable(mode);
  }

  const offKey = "student:off";
  const commands = [["MGET", offKey, `${offKey}:${id}`, `student:consent:${id}`]];
  // Only chat updates the daily attempt counter, including denied attempts.
  if (limit !== undefined) {
    const countKey = `student:count:${indiaDate.format(new Date())}:${id}`;
    commands.push(["INCR", countKey], ["EXPIRE", countKey, "172800"]);
  }
  let reply: unknown;
  try {
    const endpoint = new URL(`${baseUrl.replace(/\/+$/, "")}/pipeline`);
    if (endpoint.protocol !== "https:" || endpoint.search || endpoint.hash) return storeUnavailable(mode);
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(5_000)]);
    const response = await fetch(endpoint.href, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok) return storeUnavailable(mode);
    reply = await response.json();
    signal.throwIfAborted();
  } catch {
    return storeUnavailable(mode);
  }

  if (!Array.isArray(reply) || reply.length !== commands.length || !reply.every(isResult)) return storeUnavailable(mode);
  const [access, count, expired] = reply.map(({ result }) => result);
  if (!Array.isArray(access) || access.length !== 3 ||
      !access.every((value) => value === null || typeof value === "string")) {
    return storeUnavailable(mode);
  }
  if (limit !== undefined &&
      (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 || expired !== 1)) {
    return storeUnavailable(mode);
  }

  const [globalOff, studentOff, consent] = access;
  if (globalOff !== null) return takingBreak;
  if (studentOff !== null) return { status: 403, error: "This code is switched off. Ask the person who gave it to you." };
  if (!consent?.trim()) return { status: 403, error: "Your parent or guardian needs to sign the consent note first." };
  if (limit !== undefined && typeof count === "number" && count > limit) return { status: 429, error: "You've used today's messages. Come back tomorrow!" };
}
