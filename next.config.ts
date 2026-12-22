import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  ...(process.env.CONTAINER_BUILD === "1" ? { output: "standalone" } : {}),
};
export default config;
