import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");

/** @type {import('next').NextConfig} */
const config = {
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  // Vercel must include source files outside student-web in its build step.
  outputFileTracingIncludes: {
    "/api/chat": [
      "../docs/student-mode/tutor-instructions.md",
      "../docs/heart-rules.md",
      "../docs/student-mode/class10-maths-knowledge.md",
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(self)" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

export default config;
