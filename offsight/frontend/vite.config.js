import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The frontend talks only to the OffSight backend (VITE_API_URL); it never
// calls the LLM provider directly.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
