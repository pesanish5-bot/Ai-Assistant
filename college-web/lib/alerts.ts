import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { logProblem, site } from "./site.ts";

/** Only the browser makers' own push services: the server never sends to an address of someone's choice. */
const SERVICES = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com|(?:[a-z0-9-]+\.)*push\.apple\.com)$/;
export function pushAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1_000 || !URL.canParse(value)) return undefined;
  const { protocol, hostname, port, username } = new URL(value);
  return protocol === "https:" && !port && !username && SERVICES.test(hostname) ? value : undefined;
}

/** The website's own signature for alerts, made once and kept with the data. */
function keys() {
  const { db } = site();
  let kept = db.setting("push");
  if (!kept) db.keepSetting("push", kept = JSON.stringify(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" })));
  const jwk = JSON.parse(kept) as { x: string; y: string };
  return { key: createPrivateKey({ key: jwk as never, format: "jwk" }), open: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url") };
}
export const alertKey = (): string => keys().open;

/** Rings the owner's devices. Nothing about the person goes along: the device asks this website itself what is new (public/alerts.js). */
export async function ring(host: string, to = site().db.alerts()): Promise<void> {
  if (!to.length) return;
  const { db } = site();
  const { key, open } = keys();
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  await Promise.all(to.map(async address => {
    try {
      const claim = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(address).origin, exp: Math.floor(Date.now() / 1_000) + 43_200, sub: `https://${host}` })}`;
      const signature = sign("sha256", Buffer.from(claim), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
      const { status, body } = await fetch(address, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Authorization: `vapid t=${claim}.${signature}, k=${open}`, TTL: "86400", Urgency: "high" } });
      await body?.cancel();
      if (status === 404 || status === 410) db.dropAlert(address); // Switched off in the browser.
      else if (status >= 400) logProblem("alert", { name: "PushRefused", code: status });
    } catch (error) { logProblem("alert", error); }
  }));
}
