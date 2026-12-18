import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs on another port: proxy it (WebSocket included).
const api = process.env.API_URL ?? "http://localhost:3000";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": { target: api, ws: true }, "/watch": api, "/auth": api, "/format": api, "/format.md": api, "/privacy": api, "/healthz": api } },
  build: { outDir: "dist" },
});
