import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Next.js only looks for .env in this folder, and `next dev` fails with Node's --env-file flag.
// Variables that are already set win.
const envFile = resolve(process.cwd(), "../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const isDevelopment = process.env.NODE_ENV === "development";
/** The browser refuses to load anything else, so a mistake elsewhere does less harm. */
const contentSecurityPolicy = Object.entries({
  "default-src": "'self'",
  // Next.js puts small scripts in its pages. Development tools also need eval.
  "script-src": `'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""}`,
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data: https://cards.scryfall.io",
  "object-src": "'none'",
  "base-uri": "'none'",
  // Browsers also check where a form's answer redirects to, which is a sign-in page here.
  "form-action": "'self' https://accounts.google.com https://discord.com",
  "frame-ancestors": "'none'",
})
  .map(([name, value]) => `${name} ${value}`)
  .join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  // Only what the server needs, for the container image.
  ...(process.env.BUILD_FOR_CONTAINER === "true" && {
    output: "standalone",
    outputFileTracingRoot: resolve(process.cwd(), "../.."),
  }),
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        // Other sites do not learn which page someone came from.
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=(), payment=()",
        },
      ],
    },
  ],
  // Large collections are sent to a server action.
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  transpilePackages: ["@arcanum/core", "@arcanum/db"],
};

export default config;
