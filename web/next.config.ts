import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const useTestAuth = process.env.NEXT_PUBLIC_TEST_AUTH === "true";

const cspReportOnly = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://auth.privy.io https://*.privy.io",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://*.privy.io",
  "font-src 'self' data:",
  "connect-src 'self' https://api.paymongo.com https://auth.privy.io https://*.privy.io https://*.supabase.co wss://*.supabase.co https://*.polygon.technology https://polygon-amoy-bor-rpc.publicnode.com",
  "frame-src 'self' https://auth.privy.io https://*.privy.io",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

const nextConfig = {
  /* config options here */
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
        ],
      },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  ...(useTestAuth
    ? {
        turbopack: {
          resolveAlias: {
            "@privy-io/react-auth": "./lib/test-privy-react-auth.tsx",
            "@privy-io/server-auth": "./lib/test-privy-server-auth.ts",
          },
        },
        webpack(config: any) {
          config.resolve = config.resolve || {};
          config.resolve.alias = {
            ...(config.resolve.alias || {}),
            "@privy-io/react-auth": path.resolve(
              currentDir,
              "lib/test-privy-react-auth.tsx"
            ),
            "@privy-io/server-auth": path.resolve(
              currentDir,
              "lib/test-privy-server-auth.ts"
            ),
          };
          return config;
        },
      }
    : {}),
};

export default nextConfig;
