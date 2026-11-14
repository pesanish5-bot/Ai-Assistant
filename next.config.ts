import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // Keep production builds viable beside the local voice models on a 16 GB PC.
  experimental: { cpus: 2 },
};

export default nextConfig;
