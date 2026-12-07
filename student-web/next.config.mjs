import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");

/** @type {import('next').NextConfig} */
const config = {
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/api/chat": [
      "../docs/student-mode/tutor-instructions.md",
      "../docs/student-mode/class10-maths-knowledge.md",
    ],
  },
};

export default config;
