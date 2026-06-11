import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/jszip")) return "export-zip";
          if (id.includes("node_modules/@cloudflare/kumo") || id.includes("node_modules/@base-ui")) return "kumo";
          if (id.includes("node_modules/react")) return "react";
          if (id.includes("node_modules/lucide-react") || id.includes("node_modules/@phosphor-icons")) return "icons";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/gpu-api": {
        target: "http://192.168.31.223:8080",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/gpu-api/, ""),
      },
    },
  },
});
