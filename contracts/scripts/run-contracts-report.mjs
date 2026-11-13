import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Paths
const contractsDir = path.resolve(__dirname, '..');
const repoRootDir = path.resolve(contractsDir, '..');
const reportsDir = path.join(repoRootDir, 'reports');
const resultsPath = path.join(reportsDir, 'contracts-results.json');

// Ensure reports directory exists
if (!fs.existsSync(reportsDir)) {
  fs.mkdirSync(reportsDir, { recursive: true });
}

// Prepare Mocha preload hook to force json reporter when MOCHA_REPORTER is set
const mochaPath = path.join(contractsDir, 'node_modules', 'mocha').replace(/\\/g, '/');
const hookPath = path.join(os.tmpdir(), `blockbid-mocha-hook-${Date.now()}.cjs`);
const hookContent = `
const Mocha = require('${mochaPath}');
const origReporter = Mocha.prototype.reporter;
Mocha.prototype.reporter = function (reporter, options) {
  const chosen = process.env.MOCHA_REPORTER || reporter;
  return origReporter.call(this, chosen, options);
};
`;

fs.writeFileSync(hookPath, hookContent, 'utf8');

let hardhatExitCode = 0;
let results = [];

try {
  const normalizedHook = hookPath.replace(/\\/g, '/');
  const testCommand = 'npx hardhat test --grep "\\[TC-"';

  const res = spawnSync(testCommand, {
    cwd: contractsDir,
    shell: true,
    env: {
      ...process.env,
      NODE_OPTIONS: `--require "${normalizedHook}"`,
      MOCHA_REPORTER: 'json',
    },
    encoding: 'utf8',
  });

  hardhatExitCode = res.status ?? (res.error ? 1 : 0);

  const stdout = res.stdout || '';
  const stderr = res.stderr || '';

  try {
    const startIdx = stdout.search(/\{\s*"stats"\s*:/);
    const lastBrace = stdout.lastIndexOf('}');
    if (startIdx === -1 || lastBrace === -1 || lastBrace <= startIdx) {
      throw new Error(
        `Failed to find Mocha JSON payload in output. stdout:\n${stdout}\nstderr:\n${stderr}`
      );
    }

    const jsonStr = stdout.slice(startIdx, lastBrace + 1);
    const parsed = JSON.parse(jsonStr);

    if (Array.isArray(parsed.tests)) {
      results = parsed.tests.map((t) => {
        const matches = (t.title || '').match(/TC-[A-Z0-9-]+/g) || [];
        const tcIds = Array.from(new Set(matches));
        const hasError = t.err && Object.keys(t.err).length > 0;
        const status = hasError ? 'failed' : 'passed';
        const error = hasError
          ? t.err.message || t.err.stack || JSON.stringify(t.err)
          : null;
        const durationMs = typeof t.duration === 'number' ? t.duration : 0;

        return {
          tcIds,
          title: t.title,
          status,
          error,
          durationMs,
        };
      });
    }
  } catch (parseErr) {
    console.error('[run-contracts-report] JSON parse error:', parseErr.message);
    results = [
      {
        tcIds: [],
        title: 'Hardhat Contract Execution',
        status: 'failed',
        error: parseErr.message,
        durationMs: 0,
      },
    ];
  }
} catch (unexpectedErr) {
  console.error('[run-contracts-report] Unexpected execution error:', unexpectedErr.message);
  hardhatExitCode = 1;
  if (!results || results.length === 0) {
    results = [
      {
        tcIds: [],
        title: 'Hardhat Contract Execution Failure',
        status: 'failed',
        error: unexpectedErr.message,
        durationMs: 0,
      },
    ];
  }
} finally {
  // Clean up temporary preload hook
  try {
    if (fs.existsSync(hookPath)) {
      fs.unlinkSync(hookPath);
    }
  } catch {
    // Ignore cleanup errors
  }

  // ALWAYS flush reports/contracts-results.json in finally
  try {
    if (!Array.isArray(results) || results.length === 0) {
      results = [
        {
          tcIds: [],
          title: 'Hardhat Contract Execution',
          status: 'failed',
          error: 'No test results produced',
          durationMs: 0,
        },
      ];
    }
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2), 'utf8');
    console.log(
      `[run-contracts-report] Saved ${results.length} test result(s) to ${resultsPath}`
    );

    // Summary to stdout
    for (const r of results) {
      const icon = r.status === 'passed' ? '✔' : '✖';
      console.log(`  ${icon} [${r.tcIds.join(',')}] ${r.title} (${r.durationMs}ms)`);
    }
  } catch (writeErr) {
    console.error('[run-contracts-report] Failed to write results JSON in finally:', writeErr);
  }
}

process.exit(hardhatExitCode);
