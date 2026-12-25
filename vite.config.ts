import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

const PLACEHOLDER = "__CONVEX_DEPLOYMENT_URL__";

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Writes the build's VITE_CONVEX_URL into index.html's convex-deployment meta
 * tag, which scripts/check-dist.mjs reads before a deploy. An empty value is
 * written when the address is not set, without a build warning.
 */
function convexDeploymentMeta(address: string): Plugin {
  return {
    name: "convex-deployment-meta",
    transformIndexHtml: (html) => html.replace(PLACEHOLDER, escapeAttribute(address)),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), convexDeploymentMeta(env.VITE_CONVEX_URL ?? "")],
    build: {
      sourcemap: true,
    },
  };
});
