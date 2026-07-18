import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the built site works whether it's served at
// https://<user>.github.io/ or https://<user>.github.io/<repo>/
export default defineConfig({
  plugins: [react()],
  base: "./",
});
