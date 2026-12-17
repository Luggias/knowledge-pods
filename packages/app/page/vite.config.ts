// Builds the app's page (ADR-0063) into page/dist, which the app's server
// serves by exact name. The page is served only by that server, never by
// Vite's development server: it needs the token and the interface.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No inline script or style: the policy allows 'self' only.
    assetsInlineLimit: 0,
  },
});
