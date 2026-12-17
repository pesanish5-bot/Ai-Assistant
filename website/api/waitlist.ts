import { isIP } from "node:net";
import { validateSignup, waitlistStore } from "../lib/waitlist.ts";

const unavailable = "The waitlist is temporarily unavailable. Please try again later.";

function answer(status: number, message: string) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function reject(status: number, reason: string, message: string) {
  console.warn(reason);
  return answer(status, message);
}

export async function POST(request: Request) {
  // The hosting proxy must supply this header and overwrite any client value.
  const ip = request.headers.get("x-forwarded-for");
  if (!ip || !isIP(ip)) return reject(503, "client_ip_unavailable", unavailable);

  try {
    const store = waitlistStore(request.signal);
    const now = new Date();
    if (await store.countAttempt(ip, now) > 5) {
      return reject(429, "rate_limited", "Too many attempts today. Please try again tomorrow.");
    }

    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") {
      return reject(400, "invalid_form", "Please submit the waitlist form from the Bakshi website.");
    }
    const form = await request.formData().catch(() => null);
    if (!form) return reject(400, "invalid_form", "Please submit the waitlist form from the Bakshi website.");

    const signup = validateSignup(form);
    if (signup.error) {
      const message = signup.error === "adult_required"
        ? "The beta waitlist is for adults aged 18 or older."
        : "Please check your email, role, mode selection and consent, then try again.";
      return reject(400, signup.error, message);
    }

    const { email, role, modes } = signup;
    await store.save(email, { role, modes, consentAt: new Date().toISOString() });
    return answer(200, "Thanks, you're on the list.");
  } catch {
    return reject(503, "store_unavailable", unavailable);
  }
}
