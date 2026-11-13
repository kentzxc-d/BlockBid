import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Reporter, SerializedError, TestCase, TestModule } from "vitest/node";

export interface NormalizedTestResult {
  tcIds: string[];
  title: string;
  status: "passed" | "failed";
  error: string | null;
  durationMs: number;
}

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = path.resolve(THIS_DIR, "../../../reports/web-api-results.json");
const TC_PATTERN = /TC-[A-Z0-9-]+/g;

function formatError(err: unknown): string {
  if (!err || typeof err !== "object") {
    return String(err);
  }
  const record = err as Record<string, unknown>;
  const message = typeof record.message === "string" ? record.message : "";
  const stack = typeof record.stack === "string" ? record.stack : "";
  if (message && stack && !stack.includes(message)) {
    return `${message}\n${stack}`;
  }
  return message || stack || JSON.stringify(err);
}

function collectTestCaseResult(testCase: TestCase, moduleErrors: ReadonlyArray<SerializedError>): NormalizedTestResult | null {
  const title = testCase.name;
  const tcIds = Array.from(new Set(title.match(TC_PATTERN) ?? []));
  if (tcIds.length === 0) {
    return null;
  }

  const result = testCase.result();
  const passed = result.state === "passed";
  const diagnostic = typeof testCase.diagnostic === "function" ? testCase.diagnostic() : undefined;
  const durationMs =
    typeof diagnostic?.duration === "number" && Number.isFinite(diagnostic.duration)
      ? Number(diagnostic.duration.toFixed(2))
      : 0;

  let error: string | null = null;
  if (!passed) {
    const errors = result.errors ?? [];
    if (errors.length > 0) {
      error = errors.map(formatError).join("\n---\n");
    } else if (moduleErrors.length > 0) {
      error = moduleErrors.map(formatError).join("\n---\n");
    } else {
      error = `Test finished with state "${result.state}"`;
    }
  }

  return {
    tcIds,
    title,
    status: passed ? "passed" : "failed",
    error,
    durationMs,
  };
}

export default class TcVitestReporter implements Reporter {
  private readonly outputPath: string;

  constructor(options?: { outputPath?: string }) {
    this.outputPath = options?.outputPath ? path.resolve(options.outputPath) : REPORT_PATH;
  }

  onTestRunEnd(
    testModules: ReadonlyArray<TestModule>,
    unhandledErrors: ReadonlyArray<SerializedError>,
  ): void {
    const results: NormalizedTestResult[] = [];
    try {
      for (const testModule of testModules) {
        const moduleErrors = typeof testModule.errors === "function" ? testModule.errors() : [];
        const suiteErrors =
          typeof testModule.children?.allSuites === "function"
            ? Array.from(testModule.children.allSuites()).flatMap((suite) =>
                typeof suite.errors === "function" ? suite.errors() : [],
              )
            : [];
        const combinedModuleErrors = [...moduleErrors, ...suiteErrors];

        let collectedCount = 0;
        let failedCount = 0;
        for (const testCase of testModule.children.allTests()) {
          const entry = collectTestCaseResult(testCase, combinedModuleErrors);
          if (entry) {
            results.push(entry);
            collectedCount += 1;
            if (entry.status === "failed") {
              failedCount += 1;
            }
          }
        }

        if (combinedModuleErrors.length > 0 && (collectedCount === 0 || failedCount === 0)) {
          const moduleLabel =
            testModule.relativeModuleId || testModule.moduleId || "unknown test module";
          results.push({
            tcIds: ["MODULE-ERROR"],
            title: `Vitest module failed in ${moduleLabel}`,
            status: "failed",
            error: combinedModuleErrors.map(formatError).join("\n---\n"),
            durationMs: 0,
          });
        }
      }

      if (unhandledErrors.length > 0) {
        results.push({
          tcIds: ["UNHANDLED"],
          title:
            results.length === 0
              ? "Vitest test run failed before test execution"
              : "Vitest test run encountered unhandled errors",
          status: "failed",
          error: unhandledErrors.map(formatError).join("\n---\n"),
          durationMs: 0,
        });
      }
    } catch (collectionError) {
      results.push({
        tcIds: ["REPORTER-ERROR"],
        title: "Reporter failed while collecting test results",
        status: "failed",
        error: formatError(collectionError),
        durationMs: 0,
      });
    } finally {
      fs.mkdirSync(path.dirname(this.outputPath), { recursive: true });
      fs.writeFileSync(this.outputPath, `${JSON.stringify(results, null, 2)}\n`, "utf8");
    }
  }
}
