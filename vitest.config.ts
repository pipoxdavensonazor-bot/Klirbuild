import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // tsconfig uses jsx: "preserve" (Next compiles JSX); tests need the automatic runtime.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      // The package `import` condition points at a wasm.mjs that does not ship;
      // use the CommonJS workerd entry (same one Next/OpenNext resolve at build time).
      "@prisma/client/wasm": path.resolve(__dirname, "./node_modules/@prisma/client/wasm.js"),
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
