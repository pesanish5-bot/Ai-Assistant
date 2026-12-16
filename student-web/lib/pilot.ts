const indiaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const takingBreak = { status: 503, error: "Bakshi is taking a break. Please try again later." };

function storeUnavailable() {
  console.error(JSON.stringify({ route: "/api/chat", reason: "pilot_store_unavailable" }));
  return takingBreak;
}

function isResult(entry: unknown): entry is { result: unknown } {
  return typeof entry === "object" && entry !== null && "result" in entry && !("error" in entry);
}

export async function pilotRejection(id: string, requestSignal: AbortSignal) {
  const baseUrl = process.env.KV_REST_API_URL?.trim();
  const token = process.env.KV_REST_API_TOKEN?.trim();
  const configuredLimit = process.env.STUDENT_DAILY_LIMIT ?? "30";
  const limit = Number(configuredLimit);
  if (!baseUrl || !token || !/^[0-9]+$/.test(configuredLimit) || limit < 1 || limit > 200) {
    return storeUnavailable();
  }

  const offKey = "student:off";
  const countKey = `student:count:${indiaDate.format(new Date())}:${id}`;
  let reply: unknown;
  try {
    const endpoint = new URL(`${baseUrl.replace(/\/+$/, "")}/pipeline`);
    if (endpoint.protocol !== "https:" || endpoint.search || endpoint.hash) return storeUnavailable();
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(5_000)]);
    const response = await fetch(endpoint.href, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["MGET", offKey, `${offKey}:${id}`, `student:consent:${id}`],
        ["INCR", countKey],
        ["EXPIRE", countKey, "172800"],
      ]),
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok) return storeUnavailable();
    reply = await response.json();
    signal.throwIfAborted();
  } catch {
    return storeUnavailable();
  }

  if (!Array.isArray(reply) || reply.length !== 3 || !reply.every(isResult)) return storeUnavailable();
  const [access, count, expired] = reply.map(({ result }) => result);
  if (!Array.isArray(access) || access.length !== 3 ||
      !access.every((value) => value === null || typeof value === "string") ||
      typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 || expired !== 1) {
    return storeUnavailable();
  }

  const [globalOff, studentOff, consent] = access;
  if (globalOff !== null) return takingBreak;
  if (studentOff !== null) return { status: 403, error: "This code is switched off. Ask the person who gave it to you." };
  if (!consent?.trim()) return { status: 403, error: "Your parent or guardian needs to sign the consent note first." };
  if (count > limit) return { status: 429, error: "You've used today's messages. Come back tomorrow!" };
}
