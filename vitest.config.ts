import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({ resolve: { alias: { "@flyground/editor": fileURLToPath(new URL("./packages/editor/src", import.meta.url)), "@": fileURLToPath(new URL("./src", import.meta.url)) } }, test:{ include: ["tests/unit/**/*.test.ts"], testTimeout: 15000 } });
