import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { agentUpgrade: false },
  agentRules: false,
  async redirects() {
    return [
      {
        source: "/",
        destination: "/signup",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
