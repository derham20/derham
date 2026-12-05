import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

function loadOfficeDevCerts(): { cert: Buffer; key: Buffer } | null {
  const certDir = path.join(os.homedir(), ".office-addin-dev-certs");
  const certPath = path.join(certDir, "localhost.crt");
  const keyPath = path.join(certDir, "localhost.key");
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    return { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
  }
  return null;
}

const officeCerts = loadOfficeDevCerts();

export default defineConfig({
  plugins: [
    viteReact(),
    tailwindcss(),
    ...(officeCerts ? [] : [basicSsl()]),
  ],
  server: {
    host: "localhost",
    port: 3002,
    strictPort: true,
    ...(officeCerts ? { https: officeCerts } : {}),
    proxy: {
      "/api": {
        target: process.env.VITE_BACKEND_URL || "http://localhost:8000",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
  preview: {
    host: "localhost",
    port: 3002,
    strictPort: true,
    ...(officeCerts ? { https: officeCerts } : {}),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
