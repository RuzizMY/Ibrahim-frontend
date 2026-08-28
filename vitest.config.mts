import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Scoped to lib/** on purpose. The block diff engine is the one piece of this
 * app where a subtle bug silently corrupts users' documents with nothing to
 * catch it, so it gets unit tests even though the rest of the app has none.
 *
 * No React plugin: these are pure TS modules, no JSX. (@vitejs/plugin-react
 * also conflicts with the Babel 7 that shadcn pins.)
 */
export default defineConfig({
  test: {
    include: ["lib/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
});
