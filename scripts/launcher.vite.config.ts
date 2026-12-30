// The Claude plugin's program as one Node file ([[mcp-server#The launcher]]).
import { defineConfig } from "vite";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");

export default defineConfig({
  root: REPO,
  logLevel: "warn",
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: path.join(REPO, "scripts/launcher.ts"),
    outDir: path.join(REPO, "dist-claude-plugin/solenoid/server"),
    emptyOutDir: true,
    target: "node20",
    minify: true,
    rollupOptions: { output: { format: "es", entryFileNames: "launcher.mjs", codeSplitting: false } },
  },
});
