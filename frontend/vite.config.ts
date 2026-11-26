import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

// Modes with a real deployment behind them: npm run build, npm run build:staging
const DEPLOYED = ["production", "staging"];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname);
  if (!env.VITE_TOPIC) {
    throw new Error("Set VITE_TOPIC to the slug of the topic this frontend is for");
  }
  const plugins = [react(), tailwindcss()];
  if (DEPLOYED.includes(mode)) {
    const api = env.VITE_API_BASE ?? "";
    if (!/^https:\/\/[^/]+$/.test(api) || /\.example$/.test(api)) {
      throw new Error(
        `Set VITE_API_BASE in .env.${mode} to the API's real https address, e.g. https://api.fourfour.com (it's "${api}")`,
      );
    }
    plugins.push(headers(api));
  }
  return {
    plugins,
    server: {
      port: 5173,
      strictPort: true,
      // Docker Compose sets this to reach the API's container.
      proxy: { "/api": process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000" },
    },
  };
});

/** Writes Cloudflare's _headers file: security headers for every page, and
 * long caching for the hashed files in /assets. */
function headers(api: string): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${api}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const source = `/*
  Content-Security-Policy: ${policy}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;
  return {
    name: "cloudflare-headers",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source });
    },
  };
}
