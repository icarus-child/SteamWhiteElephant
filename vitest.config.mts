import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.join(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.{ts,tsx}"],
    env: {
      // `@testing-library/react` resolves its `act` shim from NODE_ENV.
      NODE_ENV: "test",
    },
  },
});