import { cpSync, existsSync, realpathSync } from "node:fs";
import path from "node:path";

// Where node_modules really is; in a git worktree that is the main checkout.
const repoRoot = path.dirname(realpathSync(path.join(import.meta.dirname, "..", "node_modules")));

// Hand gestures use the PC's own tracker files. Git keeps them once, in the main public folder.
for (const name of ["LICENSE.txt", "hand_landmarker.task", "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm"]) {
  const here = path.join(import.meta.dirname, "public", "mediapipe", name);
  const there = path.join(import.meta.dirname, "..", "public", "mediapipe", name);
  if (!existsSync(here) && existsSync(there)) cpSync(there, here);
}

/** @type {import('next').NextConfig} */
export default {
  agentRules: false,
  devIndicators: false,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // Everything the server needs in one folder, so nothing is installed or built there (server/pack.mjs).
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  images: { unoptimized: true },
  experimental: { cpus: 2 },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }];
  },
};
