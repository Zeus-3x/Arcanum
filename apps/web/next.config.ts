import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@arcanum/core", "@arcanum/db"],
};

export default config;
