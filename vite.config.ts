import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: "./",
  build: { target: mode === "legacy" ? "chrome108" : "es2020" },
  plugins: [react(), ...(mode === "legacy" ? [] : [tailwindcss()]), viteSingleFile()],
  resolve: {
    alias: {
      "@app-style": path.resolve(__dirname, mode === "legacy" ? ".ran-build/legacy.css" : "src/index.css"),
      "@": path.resolve(__dirname, "src"),
    },
  },
}));
