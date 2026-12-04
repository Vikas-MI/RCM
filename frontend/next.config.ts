import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["node:sqlite"],
  allowedDevOrigins: [
    "192.168.1.191:3005",
    "192.168.1.191",
    "localhost:3005",
    "localhost",
    "127.0.0.1:3005",
    "127.0.0.1",
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
