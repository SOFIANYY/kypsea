import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const repoRoot = path.resolve(import.meta.dirname, "..");
const webRoot = import.meta.dirname;

function linkAssociation(env: Record<string, string>) {
  const teamId = env.APPLE_TEAM_ID?.trim();
  const fingerprints = (env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const aasa = teamId
    ? {
        applinks: {
          apps: [],
          details: [
            {
              appIDs: [`${teamId}.app.kypsea.mobile`],
              components: [{ "/": "/pay/*" }],
            },
          ],
        },
      }
    : null;
  const assetlinks = fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: "app.kypsea.mobile",
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]
    : null;
  return { aasa, assetlinks };
}

function wellKnownPlugin(env: Record<string, string>): Plugin {
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const url = req.url?.split("?")[0];
    const { aasa, assetlinks } = linkAssociation(env);
    if (url === "/.well-known/apple-app-site-association") {
      if (!aasa) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(aasa));
      return;
    }
    if (url === "/.well-known/assetlinks.json") {
      if (!assetlinks) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(assetlinks));
      return;
    }
    next();
  };

  return {
    name: "kypsea-well-known",
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    closeBundle() {
      const { aasa, assetlinks } = linkAssociation(env);
      if (!aasa && !assetlinks) return;
      const dir = path.resolve(webRoot, "dist/.well-known");
      fs.mkdirSync(dir, { recursive: true });
      if (aasa) fs.writeFileSync(path.join(dir, "apple-app-site-association"), JSON.stringify(aasa));
      if (assetlinks) fs.writeFileSync(path.join(dir, "assetlinks.json"), JSON.stringify(assetlinks));
    },
  };
}

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, webRoot, "");
  const env = {
    ...fileEnv,
    APPLE_TEAM_ID: process.env.APPLE_TEAM_ID || fileEnv.APPLE_TEAM_ID,
    ANDROID_CERT_SHA256: process.env.ANDROID_CERT_SHA256 || fileEnv.ANDROID_CERT_SHA256,
  };
  return {
  plugins: [react(), wellKnownPlugin(env)],
  resolve: {
    alias: {
      "@locales": path.resolve(repoRoot, "locales"),
    },
  },
  server: {
    port: 5173,
    headers: {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
    },
    fs: { allow: [repoRoot] },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
        rewrite: (url) => url.replace(/^\/api/, ""),
      },
      "/uploads": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:4000",
        ws: true,
      },
      "/tiles": {
        target: "https://tile.openstreetmap.org",
        changeOrigin: true,
        rewrite: (url) => url.replace(/^\/tiles/, ""),
        headers: { "User-Agent": "Kypsea/1.0 (local development)" },
      },
    },
  },
  };
});
