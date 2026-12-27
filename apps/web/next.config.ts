import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Next.js only looks for .env in this folder, and `next dev` fails with Node's --env-file flag.
// Variables that are already set win.
const envFile = resolve(process.cwd(), "../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  // Large collections are sent to a server action.
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  transpilePackages: ["@arcanum/core", "@arcanum/db"],
};

export default config;
