import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const useTestAuth = process.env.NEXT_PUBLIC_TEST_AUTH === "true";

const nextConfig = {
  /* config options here */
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
