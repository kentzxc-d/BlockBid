import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { startFakeSupabaseServer } from "../tests/helpers/fake-supabase-server.mjs";
import { PERSONA_BY_CODE, createSeedData } from "../tests/helpers/seed-fixtures.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const webDir = path.join(repoRoot, "web");
const contractsDir = path.join(repoRoot, "contracts");
const reportsDir = path.join(repoRoot, "reports");

const PORTS = {
  hardhat: 8545,
  supabase: 54321,
  controlAi: 5001,
  next: 3000,
};

const HARDHAT_MNEMONIC =
  "test test test test test test test test test test test junk";

const requireFromContracts = createRequire(
  path.join(contractsDir, "package.json")
);
const { ethers } = requireFromContracts("ethers");

function deriveHardhatAccounts() {
  const hdRoot = ethers.HDNodeWallet.fromMnemonic(
    ethers.Mnemonic.fromPhrase(HARDHAT_MNEMONIC),
    "m/44'/60'/0'/0"
  );
  const accounts = [];
  for (let i = 0; i < 8; i++) {
    const child = hdRoot.deriveChild(i);
    accounts.push({
      index: i,
      address: child.address,
      privateKey: child.privateKey,
    });
  }
  return accounts;
}

function assertPortFree(port, name) {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.once("error", (err) => {
      reject(
        new Error(
          `Port ${port} (${name}) is already in use: ${err.message}. Clean up stray processes before running E2E harness.`
        )
      );
    });
    tester.once("listening", () => {
      tester.close(() => resolve());
    });
    tester.listen(port, "127.0.0.1");
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRpcReady(rpcUrl, proc, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(
        `Hardhat node exited prematurely with code ${proc.exitCode}`
      );
    }
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_chainId",
          params: [],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.result) return json.result;
      }
    } catch {
      // Retry until timeout
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for Hardhat RPC at ${rpcUrl}`);
}

async function waitForNextReady(baseUrl, proc, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(
        `Next.js server exited prematurely with code ${proc.exitCode}`
      );
    }
    try {
      const portalRes = await fetch(`${baseUrl}/portal`);
      if (portalRes.ok) {
        // Also verify Edge route & test-privy-server-auth alias compile cleanly.
        const apiRes = await fetch(`${baseUrl}/api/acquisitions`);
        if (apiRes.status < 500) {
          return;
        }
      }
    } catch {
      // Retry until timeout
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for Next.js dev server at ${baseUrl}`);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendCorsJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, x-client-info, apikey",
  });
  res.end(JSON.stringify(payload));
}

function loadContractArtifact(relPath) {
  const fullPath = path.join(contractsDir, "artifacts/contracts", relPath);
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

async function deployContractsAndMint(rpcUrl, accounts) {
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const deployer = new ethers.Wallet(accounts[0].privateKey, provider);
  let nextNonce = await provider.getTransactionCount(
    deployer.address,
    "pending"
  );

  const tokenArtifact = loadContractArtifact(
    "BlockBidToken.sol/BlockBidToken.json"
  );
  const blockBidArtifact = loadContractArtifact("BlockBid.sol/BlockBid.json");
  const badgeArtifact = loadContractArtifact(
    "VerifiedBadge.sol/VerifiedBadge.json"
  );

  const TokenFactory = new ethers.ContractFactory(
    tokenArtifact.abi,
    tokenArtifact.bytecode,
    deployer
  );
  const phpb = await TokenFactory.deploy({ nonce: nextNonce++ });
  await phpb.waitForDeployment();
  const phpbAddress = await phpb.getAddress();

  const BlockBidFactory = new ethers.ContractFactory(
    blockBidArtifact.abi,
    blockBidArtifact.bytecode,
    deployer
  );
  const blockBid = await BlockBidFactory.deploy(phpbAddress, {
    nonce: nextNonce++,
  });
  await blockBid.waitForDeployment();
  const blockBidAddress = await blockBid.getAddress();

  const BadgeFactory = new ethers.ContractFactory(
    badgeArtifact.abi,
    badgeArtifact.bytecode,
    deployer
  );
  const badge = await BadgeFactory.deploy(accounts[0].address, {
    nonce: nextNonce++,
  });
  await badge.waitForDeployment();
  const badgeAddress = await badge.getAddress();

  // Mint 100,000 PHPB each to SUP-001, SUP-003, SUP-004
  const mintAmount = ethers.parseEther("100000");
  const recipients = [
    PERSONA_BY_CODE["SUP-001"].wallet_address,
    PERSONA_BY_CODE["SUP-003"].wallet_address,
    PERSONA_BY_CODE["SUP-004"].wallet_address,
  ];
  for (const addr of recipients) {
    const tx = await phpb.mint(addr, mintAmount, { nonce: nextNonce++ });
    await tx.wait();
  }

  const initialSnapshotId = await provider.send("evm_snapshot", []);

  return {
    provider,
    phpb,
    blockBid,
    phpbAddress,
    blockBidAddress,
    badgeAddress,
    initialSnapshotId,
  };
}

function startControlAndAiServer({
  port,
  rpcUrl,
  provider,
  phpb,
  blockBid,
  accounts,
  initialSnapshotId,
  contractsInfo,
}) {
  let currentSnapshotId = initialSnapshotId;
  let aiFaultState = { mode: "none", status: 500, error: "AI service outage" };
  let resetLock = Promise.resolve();

  const runWithResetLock = (fn) => {
    const next = resetLock.then(fn, fn);
    resetLock = next.catch(() => {});
    return next;
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, x-client-info, apikey",
      });
      return res.end();
    }

    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);

    try {
      if (url.pathname === "/health" && req.method === "GET") {
        return sendCorsJson(res, 200, { ok: true, rpcUrl });
      }

      if (url.pathname === "/__control/contracts" && req.method === "GET") {
        return sendCorsJson(res, 200, { rpcUrl, ...contractsInfo });
      }

      if (url.pathname === "/__control/phpb-balance" && req.method === "GET") {
        const address = url.searchParams.get("address") || "";
        const bal = await phpb.balanceOf(address);
        return sendCorsJson(res, 200, { wei: bal.toString() });
      }

      if (url.pathname === "/__control/locked-bond" && req.method === "GET") {
        const projectId = url.searchParams.get("projectId") || "";
        const address = url.searchParams.get("address") || "";
        const bond = await blockBid.lockedBonds(projectId, address);
        return sendCorsJson(res, 200, { wei: bond.toString() });
      }

      if (url.pathname === "/__control/commit-bid" && req.method === "POST") {
        const body = await readJsonBody(req);
        const { supplierAddress, projectId, bidHash, bondWei } = body || {};
        const acc = accounts.find(
          (a) =>
            a.address.toLowerCase() ===
            String(supplierAddress || "").toLowerCase()
        );
        if (!acc) {
          return sendCorsJson(res, 400, {
            error: `Unknown Hardhat test wallet: ${supplierAddress}`,
          });
        }
        const freshProvider = new ethers.JsonRpcProvider(rpcUrl, undefined, {
          cacheTimeout: -1,
        });
        try {
          const signer = new ethers.Wallet(acc.privateKey, freshProvider);
          const baseNonce = await freshProvider.getTransactionCount(
            acc.address,
            "pending"
          );
          const amount = BigInt(bondWei);
          const phpbAsSupplier = new ethers.Contract(
            contractsInfo.tokenAddress,
            phpb.interface,
            signer
          );
          const blockBidAsSupplier = new ethers.Contract(
            contractsInfo.contractAddress,
            blockBid.interface,
            signer
          );
          const approveTx = await phpbAsSupplier.approve(
            contractsInfo.contractAddress,
            amount,
            { nonce: baseNonce }
          );
          await approveTx.wait();
          const commitTx = await blockBidAsSupplier.commitBid(
            String(projectId),
            String(bidHash),
            amount,
            { nonce: baseNonce + 1 }
          );
          const receipt = await commitTx.wait();
          return sendCorsJson(res, 200, { ok: true, txHash: receipt.hash });
        } finally {
          freshProvider.destroy();
        }
      }

      if (url.pathname === "/__control/ai-fault" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!body || !body.mode || body.mode === "none") {
          aiFaultState = {
            mode: "none",
            status: 500,
            error: "AI service outage",
          };
        } else {
          aiFaultState = {
            mode: String(body.mode),
            status: Number(body.status || 500),
            error: String(body.error || "AI service temporarily unavailable"),
            delayMs: Number(body.delayMs || 0),
          };
        }
        return sendCorsJson(res, 200, { ok: true, aiFaultState });
      }

      if (url.pathname === "/__control/evm-reset" && req.method === "POST") {
        const result = await runWithResetLock(async () => {
          const reverted = await provider.send("evm_revert", [
            currentSnapshotId,
          ]);
          if (!reverted) {
            throw new Error(
              `evm_revert failed for snapshot ${currentSnapshotId}`
            );
          }
          currentSnapshotId = await provider.send("evm_snapshot", []);
          aiFaultState = {
            mode: "none",
            status: 500,
            error: "AI service outage",
          };
          return {
            ok: true,
            snapshotId: currentSnapshotId,
            ...contractsInfo,
          };
        });
        return sendCorsJson(res, 200, result);
      }

      if (url.pathname === "/api/ai/enhance" && req.method === "POST") {
        if (aiFaultState.mode === "error") {
          return sendCorsJson(res, aiFaultState.status || 500, {
            error: aiFaultState.error || "AI service outage",
          });
        }
        if (aiFaultState.mode === "timeout") {
          await delay(aiFaultState.delayMs || 2500);
          return sendCorsJson(res, 504, {
            error: aiFaultState.error || "AI service timed out",
          });
        }

        const body = await readJsonBody(req);
        const text = body?.text;
        const type = body?.type;
        if (!text || !type) {
          return sendCorsJson(res, 400, {
            error: "Missing required fields: text or type",
          });
        }
        if (type !== "procurement" && type !== "bid") {
          return sendCorsJson(res, 400, {
            error: "Invalid type. Must be 'procurement' or 'bid'.",
          });
        }

        return sendCorsJson(res, 200, {
          success: true,
          enhancedText: `Enhanced (${type}): ${String(text).trim()}`,
        });
      }

      if (url.pathname === "/api/ai/evaluate-bids" && req.method === "POST") {
        if (aiFaultState.mode === "error") {
          return sendCorsJson(res, aiFaultState.status || 500, {
            error: aiFaultState.error || "AI service outage",
          });
        }
        if (aiFaultState.mode === "timeout") {
          await delay(aiFaultState.delayMs || 2500);
          return sendCorsJson(res, 504, {
            error: aiFaultState.error || "AI service timed out",
          });
        }

        const body = await readJsonBody(req);
        const criteriaList = Array.isArray(body?.criteria) ? body.criteria : [];
        const bidsList = Array.isArray(body?.bids) ? body.bids : [];
        if (criteriaList.length === 0 || bidsList.length === 0) {
          return sendCorsJson(res, 400, {
            error: "Missing criteria or bids for AI evaluation",
          });
        }

        const evaluations = bidsList.map((bid, idx) => {
          const alias = String(bid?.supplierAlias || "");
          const repEntry = Array.isArray(bid?.proposalAnswers)
            ? bid.proposalAnswers.find((a) =>
                String(a?.criteria || "").toLowerCase().includes("reputation")
              )
            : null;
          const repMatch = String(repEntry?.value || "").match(/(\d+)/);
          const repNum = repMatch ? Number(repMatch[1]) : 75;
          const ratio =
            alias === "Supplier-3F8A"
              ? 0.92
              : Math.max(0.7, Math.min(0.88, 0.72 + (repNum / 100) * 0.14 - idx * 0.02));

          const scores = criteriaList.map((crit) => {
            const maxWeight = Number(crit?.weight) || 0;
            const scoreAchieved = Math.max(
              0,
              Math.min(maxWeight, Math.round(maxWeight * ratio))
            );
            return {
              criterionName: String(crit?.name || "Criterion"),
              scoreAchieved,
              maxWeight,
              reasoning: `Evaluated ${String(crit?.name || "criterion")} based on submitted proposal details.`,
            };
          });

          const totalScore = scores.reduce((sum, s) => sum + s.scoreAchieved, 0);
          return {
            bidId: String(bid?.bidId || `bid-${idx + 1}`),
            scores,
            totalScore,
            aiSummary: `AI assessment for sealed bidder: strong technical compliance and competitive commercial terms (Total ${totalScore}/100).`,
          };
        });

        return sendCorsJson(res, 200, { evaluations });
      }

      return sendCorsJson(res, 404, { error: "Not found" });
    } catch (err) {
      return sendCorsJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((resClose, rejClose) =>
            server.close((err) => (err ? rejClose(err) : resClose()))
          ),
      });
    });
  });
}

function stripAnsi(input) {
  if (!input) return "";
  return String(input).replace(/\u001b\[[0-9;]*m/g, "");
}

function extractTcIds(text) {
  const seen = new Set();
  const out = [];
  for (const m of String(text).matchAll(/\b(TC-[A-Z]+-\d+)\b/g)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      out.push(m[1]);
    }
  }
  return out;
}

function normalizePlaywrightReport(rawJsonPath, outputJsonPath) {
  fs.mkdirSync(path.dirname(outputJsonPath), { recursive: true });

  if (!fs.existsSync(rawJsonPath)) {
    const fallback = [
      {
        tcIds: [],
        title: "Playwright harness failure (no raw JSON report emitted)",
        status: "failed",
        error: `Missing Playwright JSON output at ${rawJsonPath}`,
        durationMs: 0,
      },
    ];
    fs.writeFileSync(outputJsonPath, JSON.stringify(fallback, null, 2));
    return;
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(rawJsonPath, "utf8"));
  } catch (err) {
    const fallback = [
      {
        tcIds: [],
        title: "Playwright harness failure (unparseable JSON report)",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      },
    ];
    fs.writeFileSync(outputJsonPath, JSON.stringify(fallback, null, 2));
    return;
  }

  const entries = [];

  function walkSuite(suite, parentTitles) {
    const isFileSuite =
      suite.file &&
      (suite.title === suite.file ||
        suite.title === path.basename(suite.file));
    const nextTitles =
      suite.title && !isFileSuite
        ? [...parentTitles, suite.title]
        : parentTitles;

    for (const spec of suite.specs || []) {
      const fullTitle =
        nextTitles.length > 0
          ? `${nextTitles.join(" > ")} > ${spec.title}`
          : spec.title;
      const tcIds = extractTcIds(fullTitle);
      const tests = spec.tests || [];

      if (tests.length === 0) {
        entries.push({
          tcIds,
          title: fullTitle,
          status: spec.ok ? "passed" : "failed",
          error: spec.ok ? null : "No test execution record",
          durationMs: 0,
        });
        continue;
      }

      for (const t of tests) {
        const results = t.results || [];
        const lastResult = results[results.length - 1];
        const durationMs = Number(
          results.reduce((sum, r) => sum + Number(r.duration || 0), 0).toFixed(2)
        );

        let status = "failed";
        if (t.status === "skipped" || lastResult?.status === "skipped") {
          status = "skipped";
        } else if (
          t.status === "expected" ||
          lastResult?.status === "passed" ||
          spec.ok === true
        ) {
          status = "passed";
        }

        let error = null;
        if (status === "failed") {
          const msg =
            lastResult?.error?.message ||
            lastResult?.errors?.[0]?.message ||
            "Playwright test failed";
          error = stripAnsi(msg).trim();
        }

        entries.push({
          tcIds,
          title: fullTitle,
          status,
          error,
          durationMs,
        });
      }
    }

    for (const child of suite.suites || []) {
      walkSuite(child, nextTitles);
    }
  }

  for (const suite of raw.suites || []) {
    walkSuite(suite, []);
  }

  fs.writeFileSync(outputJsonPath, JSON.stringify(entries, null, 2));
}

function killProcessTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  const pid = proc.pid;
  if (!pid) return;

  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
    if (proc.exitCode === null) {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }
}

async function main() {
  fs.mkdirSync(reportsDir, { recursive: true });
  const rawReportPath = path.join(reportsDir, "playwright-raw.json");
  const normalizedReportPath = path.join(reportsDir, "playwright-results.json");
  if (fs.existsSync(rawReportPath)) {
    fs.unlinkSync(rawReportPath);
  }

  const accounts = deriveHardhatAccounts();
  if (
    accounts[0].address.toLowerCase() !==
      PERSONA_BY_CODE["ADMIN-001"].wallet_address.toLowerCase() ||
    accounts[1].address.toLowerCase() !==
      PERSONA_BY_CODE["SUP-001"].wallet_address.toLowerCase() ||
    accounts[3].address.toLowerCase() !==
      PERSONA_BY_CODE["SUP-003"].wallet_address.toLowerCase() ||
    accounts[4].address.toLowerCase() !==
      PERSONA_BY_CODE["SUP-004"].wallet_address.toLowerCase() ||
    accounts[5].address.toLowerCase() !==
      PERSONA_BY_CODE["REQ-001"].wallet_address.toLowerCase()
  ) {
    throw new Error(
      "Hardhat derived accounts do not match PERSONA_BY_CODE wallet addresses"
    );
  }

  await assertPortFree(PORTS.hardhat, "Hardhat");
  await assertPortFree(PORTS.supabase, "Fake Supabase");
  await assertPortFree(PORTS.controlAi, "AI Stub / Control");
  await assertPortFree(PORTS.next, "Next.js");

  let hardhatProc = null;
  let nextProc = null;
  let fakeSupabase = null;
  let controlServer = null;
  let pwProc = null;
  let exitCode = 1;
  let cleanedUp = false;

  const cleanupProcesses = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    killProcessTree(pwProc);
    killProcessTree(nextProc);
    killProcessTree(hardhatProc);
    await Promise.allSettled([
      controlServer?.close?.(),
      fakeSupabase?.close?.(),
    ]);
  };

  const onSignal = (signal) => {
    console.error(`Received ${signal}; cleaning up E2E harness child processes...`);
    killProcessTree(pwProc);
    killProcessTree(nextProc);
    killProcessTree(hardhatProc);
    cleanupProcesses().finally(() => {
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  };

  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    const rpcUrl = `http://127.0.0.1:${PORTS.hardhat}`;
    const hardhatBin = path.join(
      contractsDir,
      "node_modules/hardhat/internal/cli/bootstrap.js"
    );
    hardhatProc = spawn(
      process.execPath,
      [hardhatBin, "node", "--hostname", "127.0.0.1", "--port", String(PORTS.hardhat)],
      {
        cwd: contractsDir,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }
    );

    const hardhatLogs = [];
    hardhatProc.stderr?.on("data", (d) => hardhatLogs.push(d.toString()));
    hardhatProc.stdout?.on("data", (d) => hardhatLogs.push(d.toString()));

    await waitForRpcReady(rpcUrl, hardhatProc);

    const {
      provider,
      phpb,
      blockBid,
      phpbAddress,
      blockBidAddress,
      badgeAddress,
      initialSnapshotId,
    } = await deployContractsAndMint(rpcUrl, accounts);

    fakeSupabase = await startFakeSupabaseServer({
      port: PORTS.supabase,
      initialData: createSeedData(),
    });

    controlServer = await startControlAndAiServer({
      port: PORTS.controlAi,
      rpcUrl,
      provider,
      phpb,
      blockBid,
      accounts,
      initialSnapshotId,
      contractsInfo: {
        contractAddress: blockBidAddress,
        tokenAddress: phpbAddress,
        badgeAddress,
      },
    });

    // Explicit env overrides for EVERY key in web/.env.local to guarantee zero live calls.
    const nextEnv = {
      ...process.env,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(PORTS.next),
      HOSTNAME: "127.0.0.1",
      NEXT_PUBLIC_TEST_AUTH: "true",
      NEXT_PUBLIC_PRIVY_APP_ID: "test-privy-app-id",
      PRIVY_APP_ID: "test-privy-app-id",
      PRIVY_APP_SECRET: "test-privy-app-secret",
      NEXT_PUBLIC_SUPABASE_URL: fakeSupabase.url,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-anon-key",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      SUPABASE_SECRET_KEY: "test-service-role-key",
      NEXT_PUBLIC_CHAIN: "localhost",
      NEXT_PUBLIC_RPC_URL: rpcUrl,
      NEXT_PUBLIC_CONTRACT_ADDRESS: blockBidAddress,
      NEXT_PUBLIC_PHPB_ADDRESS: phpbAddress,
      NEXT_PUBLIC_VERIFIED_BADGE_ADDRESS: badgeAddress,
      NEXT_PUBLIC_BACKEND_URL: controlServer.url,
      ADMIN_PRIVATE_KEY: accounts[0].privateKey,
      GOOGLE_GENERATIVE_AI_API_KEY: "",
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: "",
      RESEND_API_KEY: "",
      RESEND_WEBHOOK_SECRET_KEY: "test-resend-webhook-secret",
      PAYMONGO_SECRET_KEY: "test-paymongo-key",
      PAYMONGO_WEBHOOK_SECRET_KEY: "test-paymongo-webhook-secret",
      XENDIT_SECRET_KEY: "test-xendit-key",
      XENDIT_CALLBACK_TOKEN: "test-xendit-callback-token",
      WEBHOOK_SECRET: "test-webhook-secret",
      DATABASE_URL: "",
    };

    if (!nextEnv.NEXT_PUBLIC_SUPABASE_URL.startsWith("http://127.0.0.1:")) {
      throw new Error(
        `Isolation check failed: NEXT_PUBLIC_SUPABASE_URL=${nextEnv.NEXT_PUBLIC_SUPABASE_URL}`
      );
    }
    if (nextEnv.NEXT_PUBLIC_RPC_URL !== "http://127.0.0.1:8545") {
      throw new Error(
        `Isolation check failed: NEXT_PUBLIC_RPC_URL=${nextEnv.NEXT_PUBLIC_RPC_URL}`
      );
    }
    if (nextEnv.NEXT_PUBLIC_TEST_AUTH !== "true") {
      throw new Error("Isolation check failed: NEXT_PUBLIC_TEST_AUTH !== true");
    }

    const nextBin = path.join(webDir, "node_modules/next/dist/bin/next");
    nextProc = spawn(
      process.execPath,
      [nextBin, "dev", "-H", "127.0.0.1", "-p", String(PORTS.next)],
      {
        cwd: webDir,
        env: nextEnv,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }
    );

    const nextLogs = [];
    nextProc.stdout?.on("data", (d) => nextLogs.push(d.toString()));
    nextProc.stderr?.on("data", (d) => nextLogs.push(d.toString()));

    const baseUrl = `http://127.0.0.1:${PORTS.next}`;
    try {
      await waitForNextReady(baseUrl, nextProc);
    } catch (err) {
      console.error("Next.js startup logs:\n" + nextLogs.slice(-30).join(""));
      throw err;
    }

    const playwrightCli = path.join(
      webDir,
      "node_modules/@playwright/test/cli.js"
    );
    const extraArgs = process.argv.slice(2);
    const pwArgs = [
      playwrightCli,
      "test",
      "--config",
      path.join(webDir, "playwright.config.ts"),
      ...extraArgs,
    ];

    exitCode = await new Promise((resolve) => {
      pwProc = spawn(process.execPath, pwArgs, {
        cwd: webDir,
        env: {
          ...process.env,
          PLAYWRIGHT_BASE_URL: baseUrl,
          PLAYWRIGHT_JSON_OUTPUT_NAME: rawReportPath,
          E2E_RPC_URL: rpcUrl,
          E2E_SUPABASE_URL: fakeSupabase.url,
          E2E_CONTROL_URL: controlServer.url,
          E2E_CONTRACT_ADDRESS: blockBidAddress,
          E2E_PHPB_ADDRESS: phpbAddress,
          E2E_BADGE_ADDRESS: badgeAddress,
        },
        stdio: "inherit",
        windowsHide: true,
      });

      pwProc.on("exit", (code) => {
        resolve(typeof code === "number" ? code : 1);
      });
      pwProc.on("error", (err) => {
        console.error("Playwright process error:", err);
        resolve(1);
      });
    });
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);

    try {
      normalizePlaywrightReport(rawReportPath, normalizedReportPath);
    } catch (normErr) {
      console.error("Failed to normalize Playwright report:", normErr);
    }

    await cleanupProcesses();
  }

  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error("E2E harness error:", err);
  process.exitCode = 1;
});
