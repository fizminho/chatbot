import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: resolve(projectRoot, "frontend"),
  base: "./",
  // The frontend type-check config is separate from the repository tsconfig.
  // Pin Vite's JSX transform here so production bundles use react/jsx-runtime
  // instead of emitting references to a browser-global React variable.
  esbuild: {
    jsx: "automatic",
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: resolve(projectRoot, "dist/frontend"),
    emptyOutDir: true,
    sourcemap: false,
  },
});
