import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The demo runs only from this development server, bound to 127.0.0.1,
// and is never built or deployed (ADR-0038, condition 1).
export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
});
