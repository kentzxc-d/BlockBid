import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Point envDir away from web/ so Vite/Vitest never loads web/.env.local.
  envDir: path.resolve(__dirname, "./tests"),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
    reporters: ["default", "./tests/helpers/tc-vitest-reporter.ts"],
  },
});
