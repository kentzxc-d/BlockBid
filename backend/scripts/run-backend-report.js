const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Directory paths
const backendDir = path.resolve(__dirname, '..');
const repoRootDir = path.resolve(backendDir, '..');
const reportsDir = path.join(repoRootDir, 'reports');
const resultsPath = path.join(reportsDir, 'backend-results.json');
const tempOutputFile = path.join(backendDir, '.jest-backend-results-tmp.json');

// Ensure reports directory exists
if (!fs.existsSync(reportsDir)) {
  fs.mkdirSync(reportsDir, { recursive: true });
}

let jestExitCode = 0;
let results = [];

try {
  const jestBin = require.resolve('jest/bin/jest', { paths: [backendDir] });
  const args = [jestBin, '--json', `--outputFile=${tempOutputFile}`];

  const res = spawnSync(process.execPath, args, {
    cwd: backendDir,
    env: process.env,
    encoding: 'utf8',
  });

  jestExitCode = res.status ?? (res.error ? 1 : 0);

  let rawJson = '';
  if (fs.existsSync(tempOutputFile)) {
    rawJson = fs.readFileSync(tempOutputFile, 'utf8');
  } else if (res.stdout) {
    // Fallback: look for JSON payload in stdout
    const startIdx = res.stdout.indexOf('{');
    const endIdx = res.stdout.lastIndexOf('}');
    if (startIdx !== -1 && endIdx > startIdx) {
      rawJson = res.stdout.slice(startIdx, endIdx + 1);
    }
  }

  if (rawJson) {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed.testResults)) {
      for (const suite of parsed.testResults) {
        if (!Array.isArray(suite.assertionResults)) continue;
        for (const assertion of suite.assertionResults) {
          const title = assertion.title || '';
          const matches = title.match(/TC-[A-Z0-9-]+/g) || [];
          const tcIds = Array.from(new Set(matches));

          // Only collect tests tagged with [TC-...]
          if (tcIds.length === 0) continue;

          const passed = assertion.status === 'passed';
          let error = null;
          if (!passed) {
            const msgs = assertion.failureMessages || [];
            error = msgs.length > 0 ? msgs.join('\n---\n') : `Test status: ${assertion.status}`;
          }

          const durationMs = typeof assertion.duration === 'number' ? assertion.duration : 0;

          results.push({
            tcIds,
            title,
            status: passed ? 'passed' : 'failed',
            error,
            durationMs,
          });
        }
      }
    }
  } else {
    throw new Error('Jest did not produce JSON output. Stderr: ' + (res.stderr || 'none'));
  }
} catch (err) {
  console.error('[run-backend-report] Error during Jest report run:', err.message);
  jestExitCode = jestExitCode || 1;
  results = [
    {
      tcIds: [],
      title: 'Jest Backend Integration Execution',
      status: 'failed',
      error: err.message,
      durationMs: 0,
    },
  ];
} finally {
  // Clean up temporary output file
  try {
    if (fs.existsSync(tempOutputFile)) {
      fs.unlinkSync(tempOutputFile);
    }
  } catch {
    // Ignore cleanup error
  }

  // ALWAYS write backend-results.json in finally
  try {
    if (!Array.isArray(results) || results.length === 0) {
      results = [
        {
          tcIds: [],
          title: 'Jest Backend Integration Execution',
          status: 'failed',
          error: 'No TC-tagged test results produced',
          durationMs: 0,
        },
      ];
    }

    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2), 'utf8');
    console.log(`[run-backend-report] Saved ${results.length} test result(s) to ${resultsPath}`);

    for (const r of results) {
      const icon = r.status === 'passed' ? '✔' : '✖';
      console.log(`  ${icon} [${r.tcIds.join(',')}] ${r.title} (${r.durationMs}ms)`);
    }
  } catch (writeErr) {
    console.error('[run-backend-report] Failed to write backend-results.json:', writeErr);
  }
}

process.exit(jestExitCode);
