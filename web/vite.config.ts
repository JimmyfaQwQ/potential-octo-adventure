import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Cloudflare plugin runs the Worker in workerd next to the dev server, so
// the page and /api share one origin in development as they do when deployed.
// It is the only Cloudflare-specific line in the frontend build.
export default defineConfig({
  plugins: [
    react(),
    cloudflare({
      configPath: "../worker/wrangler.jsonc",
      // Keep the local database, bucket and queue next to the Worker's config.
      // `wrangler d1 migrations apply --local`, run from worker/, writes there,
      // and the dev server has to read the same files.
      persistState: { path: "../worker/.wrangler/state" },
    }),
  ],
});
