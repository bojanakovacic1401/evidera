import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const port = process.env.PORT ?? (loadEnv(mode, process.cwd(), "").PORT || "3001");

  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: { "/api": `http://127.0.0.1:${port}` },
    },
    build: { outDir: "dist/web" },
  };
});
