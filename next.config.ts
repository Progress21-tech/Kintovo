import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { canonicalHostRedirects } from "./src/lib/app-url";

const isProduction = process.env.NODE_ENV === "production";

// Direct browser uploads PUT files to object storage (src/components/FileInput.tsx), so its
// origin must be allowed in connect-src. Only added when object storage is enabled.
const objectStorageOrigin = (() => {
  if (process.env.PRIVATE_STORAGE_DRIVER?.trim().toLowerCase() !== "s3" || !process.env.OBJECT_STORAGE_ENDPOINT) return "";
  try { return new URL(process.env.OBJECT_STORAGE_ENDPOINT).origin; } catch { return ""; }
})();

// Next.js injects small inline bootstrap scripts, so scripts need 'unsafe-inline' without a
// nonce pipeline. Everything else is locked to this origin: no third-party script, frame,
// plugin or form target can be introduced, and the app cannot be framed (clickjacking).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${objectStorageOrigin ? ` ${objectStorageOrigin}` : ""}${isProduction ? "" : " ws: wss:"}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "manifest-src 'self'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  experimental: {
    // Private uploads (deliverables, evidence, portfolio files) are posted through Server Actions.
    // Keep in step with UPLOAD_MAX_MB (default 15 MB) plus form overhead.
    serverActions: { bodySizeLimit: "16mb" },
    // Icon packages export thousands of modules from one barrel file. This rewrites
    // `import { X } from "@phosphor-icons/react"` to per-icon imports so the client
    // bundle only ships the icons actually used (the sidebar is on every workspace page).
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  // Sends page visits on other hosts to the canonical domain once CANONICAL_HOST_REDIRECT=true
  // (docs/custom-domain-setup.md). Off by default; API routes are never redirected.
  async redirects() {
    return canonicalHostRedirects();
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
        ],
      },
      {
        // Static brand assets never change between deploys; let browsers and CDNs keep them.
        source: "/brand/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
};

// Error monitoring (ADR-008). Inert until SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN are set.
// Browser events go to /monitoring on this site, which Sentry's plugin rewrites to its
// ingest endpoint, so the Content Security Policy above does not need a third-party origin.
// Source maps are uploaded only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  tunnelRoute: "/monitoring",
  silent: !process.env.CI,
  telemetry: false,
});
