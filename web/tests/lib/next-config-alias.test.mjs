import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const nextConfigPath = path.resolve(import.meta.dirname, "../../next.config.ts");

async function loadNextConfig(testAuthValue, tag) {
  const prev = process.env.NEXT_PUBLIC_TEST_AUTH;
  try {
    if (testAuthValue === undefined) {
      delete process.env.NEXT_PUBLIC_TEST_AUTH;
    } else {
      process.env.NEXT_PUBLIC_TEST_AUTH = testAuthValue;
    }
    const url = `${pathToFileURL(nextConfigPath).href}?case=${encodeURIComponent(tag)}&ts=${Date.now()}_${Math.random()}`;
    const mod = await import(url);
    return mod.default;
  } finally {
    if (prev === undefined) {
      delete process.env.NEXT_PUBLIC_TEST_AUTH;
    } else {
      process.env.NEXT_PUBLIC_TEST_AUTH = prev;
    }
  }
}

test("when NEXT_PUBLIC_TEST_AUTH is unset, no @privy-io/* aliases are added", async () => {
  const config = await loadNextConfig(undefined, "unset");

  assert.equal(config.eslint?.ignoreDuringBuilds, true);
  assert.equal(config.typescript?.ignoreBuildErrors, true);
  assert.equal(config.turbopack?.resolveAlias, undefined);

  if (typeof config.webpack === "function") {
    const webpackConfig = config.webpack({ resolve: { alias: { kept: "ok" } } }, {});
    assert.equal(webpackConfig.resolve.alias.kept, "ok");
    assert.equal(webpackConfig.resolve.alias["@privy-io/react-auth"], undefined);
    assert.equal(webpackConfig.resolve.alias["@privy-io/server-auth"], undefined);
  }
});

test("when NEXT_PUBLIC_TEST_AUTH is not 'true', test aliases remain inactive", async () => {
  const config = await loadNextConfig("false", "false");
  assert.equal(config.turbopack?.resolveAlias, undefined);
});

test("when NEXT_PUBLIC_TEST_AUTH === 'true', both turbopack and webpack alias @privy-io/* to test shims", async () => {
  const config = await loadNextConfig("true", "enabled");

  assert.equal(config.eslint?.ignoreDuringBuilds, true);
  assert.equal(config.typescript?.ignoreBuildErrors, true);

  assert.deepEqual(config.turbopack?.resolveAlias, {
    "@privy-io/react-auth": "./lib/test-privy-react-auth.tsx",
    "@privy-io/server-auth": "./lib/test-privy-server-auth.ts",
  });

  assert.equal(typeof config.webpack, "function");
  const webpackConfig = config.webpack({ resolve: { alias: { kept: "ok" } } }, {});
  assert.equal(webpackConfig.resolve.alias.kept, "ok");
  assert.match(webpackConfig.resolve.alias["@privy-io/react-auth"], /test-privy-react-auth\.tsx$/);
  assert.match(webpackConfig.resolve.alias["@privy-io/server-auth"], /test-privy-server-auth\.ts$/);
});
