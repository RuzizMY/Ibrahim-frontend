import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Scoped to the pure-TS modules on purpose — no component is rendered here. The
 * block diff engine is the one piece of this app where a subtle bug silently
 * corrupts users' documents with nothing to catch it, so it gets unit tests even
 * though the rest of the app has none; the observe panel suggester joins it
 * because its output is a stored dashboard, not a rendering.
 *
 * Still no React plugin (@vitejs/plugin-react conflicts with the Babel 7 that
 * shadcn pins). The tests themselves are pure TS, but the editor schema now
 * registers a custom inline content spec whose renderer is JSX, so vite's
 * transformer is told how to handle it — the app's own tsconfig says `preserve`,
 * which Next wants and vite cannot parse.
 */
export default defineConfig({
  test: {
    include: ["lib/**/*.test.ts", "components/**/*.test.ts"],
    environment: "node",
  },
  oxc: { jsx: "automatic" },
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
});
