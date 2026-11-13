import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { updateTestResults } from "./update-test-results.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const LAYERS = [
  {
    name: "contracts",
    label: "Layer 1: Smart Contracts (Hardhat)",
    cwd: path.join(REPO_ROOT, "contracts"),
    args: [path.join(REPO_ROOT, "contracts", "scripts", "run-contracts-report.mjs")],
    reportFiles: ["contracts-results.json"],
  },
  {
    name: "web-api",
    label: "Layer 2: Next.js API Routes (Vitest)",
    cwd: path.join(REPO_ROOT, "web"),
    args: [
      path.join(REPO_ROOT, "web", "node_modules", "vitest", "vitest.mjs"),
      "run",
    ],
    reportFiles: ["web-api-results.json"],
  },
  {
    name: "backend",
    label: "Layer 3: Express Backend (Jest)",
    cwd: path.join(REPO_ROOT, "backend"),
    args: [path.join(REPO_ROOT, "backend", "scripts", "run-backend-report.js")],
    reportFiles: ["backend-results.json"],
  },
  {
    name: "playwright",
    label: "Layer 4: Browser E2E (Playwright)",
    cwd: REPO_ROOT,
    args: [path.join(REPO_ROOT, "scripts", "run-e2e-harness.mjs")],
    reportFiles: ["playwright-results.json", "playwright-raw.json"],
  },
];

function killProcessTree(proc) {
  if (!proc || proc.exitCode !== null || !proc.pid) return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], {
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
    return;
  }
  try {
    proc.kill("SIGTERM");
  } catch {
    // ignore
  }
}

function runLayerProcess(layer, onSpawn) {
  const reportsDir = path.join(REPO_ROOT, "reports");
  fs.mkdirSync(reportsDir, { recursive: true });
  for (const rel of layer.reportFiles) {
    const p = path.join(reportsDir, rel);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }

  console.log(`\n============================================================`);
  console.log(`[capstone-runner] Starting ${layer.label}`);
  console.log(`============================================================`);

  const startedAt = Date.now();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      onSpawn(null);
      resolve(result);
    };

    const child = spawn(process.execPath, layer.args, {
      cwd: layer.cwd,
      env: process.env,
      stdio: "inherit",
      windowsHide: true,
    });

    onSpawn(child);

    child.on("error", (err) => {
      const durationMs = Date.now() - startedAt;
      console.error(
        `[capstone-runner] Spawn error in ${layer.name}:`,
        err.message
      );
      finish({
        exitCode: 1,
        durationMs,
        error: err.message,
      });
    });

    child.on("exit", (code, signal) => {
      const durationMs = Date.now() - startedAt;
      const exitCode = typeof code === "number" ? code : 1;
      const error =
        exitCode !== 0
          ? signal
            ? `Terminated by signal ${signal}`
            : `Exited with code ${exitCode}`
          : null;
      console.log(
        `[capstone-runner] Finished ${layer.name} (exitCode=${exitCode}, durationMs=${durationMs})`
      );
      finish({ exitCode, durationMs, error });
    });
  });
}

async function main() {
  const layerMetadata = {};
  let activeChild = null;
  let interrupted = false;

  const onSignal = (sig) => {
    interrupted = true;
    console.error(
      `\n[capstone-runner] Received ${sig}; terminating active test layer...`
    );
    killProcessTree(activeChild);
  };

  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  let reportData = null;
  let updateError = null;

  try {
    for (const layer of LAYERS) {
      if (interrupted) {
        layerMetadata[layer.name] = {
          exitCode: 130,
          durationMs: 0,
          error: "Skipped due to interrupt signal",
        };
        continue;
      }

      const result = await runLayerProcess(layer, (proc) => {
        activeChild = proc;
      });
      layerMetadata[layer.name] = result;
    }
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);

    try {
      console.log(`\n============================================================`);
      console.log(`[capstone-runner] Aggregating reports & updating Excel/archive`);
      console.log(`============================================================`);
      reportData = await updateTestResults({
        repoRoot: REPO_ROOT,
        layerMetadata,
      });
    } catch (err) {
      updateError = err;
      console.error("[capstone-runner] Failed to update test results:", err);
    }
  }

  if (reportData) {
    console.log(
      `\n[capstone-runner] Summary: ${reportData.summary.passed}/${reportData.summary.totalCases} Passed, ${reportData.summary.failed} Failed, ${reportData.summary.notExecuted} Not Executed`
    );
    for (const layer of reportData.layers) {
      console.log(
        `  - ${layer.label}: status=${layer.status}, passed=${layer.passed}, failed=${layer.failed}, total=${layer.totalTests}, exitCode=${layer.exitCode}, durationMs=${layer.durationMs}`
      );
    }
    console.log(
      `[capstone-runner] Updated workbook: ${path.join(REPO_ROOT, "BlockBid_Capstone_Test_Cases.xlsx")}`
    );
    console.log(
      `[capstone-runner] Archived summary: ${path.join(REPO_ROOT, "test-results", "summary.md")}`
    );
  }

  const anyLayerFailed = Object.values(layerMetadata).some(
    (meta) => meta.exitCode !== 0
  );
  const anyTcFailed =
    !reportData ||
    reportData.summary.failed > 0 ||
    reportData.summary.notExecuted > 0 ||
    (reportData.untaggedFailures && reportData.untaggedFailures.length > 0);

  if (interrupted || updateError || anyLayerFailed || anyTcFailed) {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error("[capstone-runner] Fatal error:", err);
  process.exitCode = 1;
});
