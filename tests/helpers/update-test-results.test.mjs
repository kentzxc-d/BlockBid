import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

import {
  aggregateResults,
  escapeXml,
  stripAnsi,
  unescapeXml,
  updateTestResults,
  updateWorkbookBuffer,
} from "../../scripts/update-test-results.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const TEMPLATE_XLSX_PATH = path.join(
  REPO_ROOT,
  "BlockBid_Capstone_Test_Cases.xlsx"
);

function parseSharedStrings(sstXml) {
  const strings = [];
  for (const siMatch of sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const parts = [];
    for (const tMatch of siMatch[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) {
      parts.push(unescapeXml(tMatch[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function parseSheetCells(sheetXml) {
  const rows = new Map();
  for (const rowMatch of sheetXml.matchAll(
    /<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g
  )) {
    const rowNum = Number(rowMatch[1]);
    const cells = new Map();
    for (const cellMatch of rowMatch[2].matchAll(
      /<c\b([^>]*?)\s*(?:\/>|>([\s\S]*?)<\/c>)/g
    )) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] ?? "";
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/);
      const styleMatch = attrs.match(/\bs="([^"]*)"/);
      const typeMatch = attrs.match(/\bt="([^"]*)"/);
      const valMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (refMatch) {
        cells.set(refMatch[1], {
          attrs,
          style: styleMatch ? styleMatch[1] : null,
          type: typeMatch ? typeMatch[1] : null,
          value: valMatch ? valMatch[1] : null,
          inner,
        });
      }
    }
    rows.set(rowNum, cells);
  }
  return rows;
}

function assertBalancedXmlTags(xml, label) {
  assert.ok(xml.startsWith("<?xml"), `${label} must start with XML declaration`);
  // Verify no unescaped control chars (invalid in XML 1.0)
  assert.equal(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(xml),
    false,
    `${label} must not contain invalid XML 1.0 control characters`
  );
  // Verify every <t ...>...</t> body has no unescaped '<' or bare '&'
  for (const tMatch of xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) {
    const body = tMatch[1];
    assert.equal(body.includes("<"), false, `${label} <t> contains raw '<'`);
    const withoutEntities = body.replace(
      /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,
      ""
    );
    assert.equal(
      withoutEntities.includes("&"),
      false,
      `${label} <t> contains unescaped '&': ${body}`
    );
  }
}

describe("update-test-results unit & round-trip XML tests", () => {
  it("strips ANSI color codes and escapes XML 1.0 entities and control chars", () => {
    const raw =
      '\x1b[31mError:\x1b[0m expected "<tag>" & \'attr\'\u0000\u0007\nnext\tline';
    assert.equal(
      stripAnsi(raw),
      'Error: expected "<tag>" & \'attr\'\u0000\u0007\nnext\tline'
    );
    assert.equal(
      escapeXml(raw),
      "Error: expected &quot;&lt;tag&gt;&quot; &amp; &apos;attr&apos;\nnext\tline"
    );
  });

  it("aggregates multi-layer results per TC-* ID accurately", () => {
    const tcRows = [
      { row: 2, tcId: "TC-RBAC-01", category: "RBAC", title: "Role guard" },
      { row: 3, tcId: "TC-PW-05", category: "Workflow", title: "Blind bid" },
      { row: 4, tcId: "TC-ERR-02", category: "Error", title: "Wallet reject" },
    ];

    const reportsByLayer = {
      contracts: [
        {
          tcIds: ["TC-PW-05"],
          title: "[TC-PW-05] bond lock",
          status: "passed",
          error: null,
          durationMs: 20,
        },
      ],
      "web-api": [
        {
          tcIds: ["TC-RBAC-01"],
          title: "[TC-RBAC-01] forbids non-admin",
          status: "passed",
          error: null,
          durationMs: 12,
        },
        {
          tcIds: ["TC-PW-05"],
          title: "[TC-PW-05] submit bid",
          status: "failed",
          error: "\x1b[31mexpected <400> to be <201> & \"valid\"\x1b[39m",
          durationMs: 9,
        },
      ],
      backend: [],
      playwright: [
        {
          tcIds: ["TC-RBAC-01"],
          title: "[TC-RBAC-01] UI guard",
          status: "passed",
          error: null,
          durationMs: 400,
        },
        {
          tcIds: ["TC-PW-05"],
          title: "[TC-PW-05] UI bid",
          status: "passed",
          error: null,
          durationMs: 900,
        },
      ],
    };

    const { testCases } = aggregateResults(tcRows, reportsByLayer);
    assert.equal(testCases.length, 3);

    // TC-RBAC-01 passed across all executed layers (web-api + playwright)
    assert.equal(testCases[0].status, "Passed");
    assert.match(testCases[0].excelValue, /^Passed/);
    assert.match(testCases[0].excelValue, /web-api: 1\/1/);
    assert.match(testCases[0].excelValue, /playwright: 1\/1/);

    // TC-PW-05 failed because web-api failed even though contracts & playwright passed
    assert.equal(testCases[1].status, "Failed");
    assert.match(testCases[1].excelValue, /^Failed — \[web-api\]/);
    assert.equal(testCases[1].excelValue.includes("\x1b["), false);
    assert.match(testCases[1].excelValue, /expected <400> to be <201> & "valid"/);

    // TC-ERR-02 had 0 tests executed -> Not Executed
    assert.equal(testCases[2].status, "Not Executed");
    assert.equal(testCases[2].excelValue, "Not Executed");
  });

  it("updates temp .xlsx copy, preserves A-G & User Stories, escapes XML, writes test-results/, and is idempotent", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "blockbid-update-results-")
    );
    try {
      const tmpWorkbook = path.join(tmpDir, "BlockBid_Capstone_Test_Cases.xlsx");
      const tmpReportsDir = path.join(tmpDir, "reports");
      const tmpResultsDir = path.join(tmpDir, "test-results");
      fs.copyFileSync(TEMPLATE_XLSX_PATH, tmpWorkbook);
      fs.mkdirSync(path.join(tmpReportsDir, "playwright-test-results"), {
        recursive: true,
      });
      // Non-JSON directory and raw artifact that must be ignored by layer reader
      fs.writeFileSync(
        path.join(tmpReportsDir, "playwright-test-results", "trace.txt"),
        "not json"
      );
      fs.writeFileSync(
        path.join(tmpReportsDir, "playwright-raw.json"),
        JSON.stringify({ suites: [] })
      );

      const longError =
        "\x1b[31mError: expect(locator).toBeVisible() failed\x1b[0m\n\n" +
        "Locator: getByText('Supplier-9C4E & <Alias>')\n" +
        "Expected: \"visible\" & 'ready'\n" +
        "Timeout: 10000ms\u0000\u0007\n\n" +
        "Call log:\n  - Expect \"toBeVisible\" with timeout 10000ms\n  " +
        "x".repeat(300);

      fs.writeFileSync(
        path.join(tmpReportsDir, "contracts-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-PW-05"],
            title: "[TC-PW-05] bond lock",
            status: "passed",
            error: null,
            durationMs: 100,
          },
          {
            tcIds: ["TC-TXN-01"],
            title: "[TC-TXN-01] over allocation",
            status: "passed",
            error: null,
            durationMs: 30,
          },
        ])
      );
      fs.writeFileSync(
        path.join(tmpReportsDir, "web-api-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-RBAC-01"],
            title: "[TC-RBAC-01] non-admin blocked",
            status: "passed",
            error: null,
            durationMs: 25,
          },
          {
            tcIds: ["TC-PW-05"],
            title: "[TC-PW-05] bid route",
            status: "failed",
            error: "\x1b[33mexpected 400 to be 201 <BidSchema & Zod>\x1b[39m",
            durationMs: 14,
          },
        ])
      );
      fs.writeFileSync(
        path.join(tmpReportsDir, "backend-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-ERR-03"],
            title: "[TC-ERR-03] AI enhance",
            status: "passed",
            error: null,
            durationMs: 18,
          },
        ])
      );
      fs.writeFileSync(
        path.join(tmpReportsDir, "playwright-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-RBAC-01"],
            title: "[TC-RBAC-01] admin redirect",
            status: "passed",
            error: null,
            durationMs: 1200,
          },
          {
            tcIds: ["TC-AUD-01"],
            title: "[TC-AUD-01] portal alias",
            status: "failed",
            error: longError,
            durationMs: 5000,
          },
          {
            tcIds: ["TC-ERR-03"],
            title: "[TC-ERR-03] draft preserved",
            status: "failed",
            error: "Expected 201, received 400 <acquisition> $$ $& $1",
            durationMs: 1500,
          },
        ])
      );

      const originalBuf = fs.readFileSync(TEMPLATE_XLSX_PATH);
      const origZip = await JSZip.loadAsync(originalBuf);
      const origSstXml = await origZip.file("xl/sharedStrings.xml").async("string");
      const origSheet1Xml = await origZip
        .file("xl/worksheets/sheet1.xml")
        .async("string");
      const origSheet2Xml = await origZip
        .file("xl/worksheets/sheet2.xml")
        .async("string");
      const origRows = parseSheetCells(origSheet1Xml);
      const origStrings = parseSharedStrings(origSstXml);
      assert.ok(
        origStrings.length >= 210,
        "template workbook must contain base shared strings"
      );

      // Run 1
      const firstRun = await updateTestResults({
        repoRoot: REPO_ROOT,
        workbookPath: tmpWorkbook,
        outputWorkbookPath: tmpWorkbook,
        reportsDir: tmpReportsDir,
        testResultsDir: tmpResultsDir,
      });

      assert.equal(firstRun.summary.totalCases, 20);
      assert.equal(firstRun.summary.passed, 2); // TC-RBAC-01, TC-TXN-01
      assert.equal(firstRun.summary.failed, 3); // TC-PW-05, TC-AUD-01, TC-ERR-03
      assert.equal(firstRun.summary.notExecuted, 15);

      const updatedBuf = fs.readFileSync(tmpWorkbook);
      const updatedZip = await JSZip.loadAsync(updatedBuf);
      const updatedSstXml = await updatedZip
        .file("xl/sharedStrings.xml")
        .async("string");
      const updatedSheet1Xml = await updatedZip
        .file("xl/worksheets/sheet1.xml")
        .async("string");
      const updatedSheet2Xml = await updatedZip
        .file("xl/worksheets/sheet2.xml")
        .async("string");

      assertBalancedXmlTags(updatedSstXml, "sharedStrings.xml");
      assertBalancedXmlTags(updatedSheet1Xml, "sheet1.xml");
      assertBalancedXmlTags(updatedSheet2Xml, "sheet2.xml");

      // User Stories sheet must be untouched
      assert.equal(updatedSheet2Xml, origSheet2Xml);

      // sst count & uniqueCount incremented accurately
      const sstAttrs = updatedSstXml.match(
        /<sst\b[^>]*\bcount="(\d+)"[^>]*\buniqueCount="(\d+)"/
      );
      assert.ok(sstAttrs, "sst must keep count and uniqueCount attributes");
      const updatedStrings = parseSharedStrings(updatedSstXml);
      assert.equal(Number(sstAttrs[2]), updatedStrings.length);
      assert.ok(updatedStrings.length > origStrings.length);
      assert.ok(Number(sstAttrs[1]) >= updatedStrings.length);

      // Columns A-G and header H1 untouched; Column H rows 2-21 keep s="2" and expected text
      const updatedRows = parseSheetCells(updatedSheet1Xml);
      assert.equal(
        updatedRows.get(1).get("H1").value,
        origRows.get(1).get("H1").value
      );
      for (let r = 2; r <= 21; r++) {
        const origRow = origRows.get(r);
        const updRow = updatedRows.get(r);
        for (const col of ["A", "B", "C", "D", "E", "F", "G"]) {
          const ref = `${col}${r}`;
          assert.equal(updRow.get(ref).style, origRow.get(ref).style);
          assert.equal(updRow.get(ref).value, origRow.get(ref).value);
        }
        const hCell = updRow.get(`H${r}`);
        assert.equal(hCell.style, "2", `H${r} must preserve style s="2"`);
        assert.equal(hCell.type, "s", `H${r} must keep t="s"`);
        const resolved = updatedStrings[Number(hCell.value)];
        const tcId = updatedStrings[Number(updRow.get(`A${r}`).value)];
        if (tcId === "TC-RBAC-01") {
          assert.match(resolved, /^Passed/);
        } else if (tcId === "TC-PW-05") {
          assert.match(resolved, /^Failed — \[web-api\]/);
          assert.match(resolved, /<BidSchema & Zod>/);
        } else if (tcId === "TC-AUD-01") {
          assert.match(resolved, /^Failed — \[playwright\]/);
          assert.equal(resolved.includes("\x1b["), false);
          assert.equal(resolved.includes("Call log:"), false);
          assert.ok(resolved.length <= 260, "Column H cell should stay concise");
        } else if (tcId === "TC-ERR-03") {
          assert.match(resolved, /^Failed — \[playwright\]/);
          assert.match(resolved, /\$\$ \$& \$1/);
        } else if (tcId === "TC-TXN-01") {
          assert.match(resolved, /^Passed/);
        } else {
          assert.equal(resolved, "Not Executed");
        }
      }

      // Verify test-results/ archive files
      assert.ok(fs.existsSync(path.join(tmpResultsDir, "summary.md")));
      assert.ok(fs.existsSync(path.join(tmpResultsDir, "results.json")));
      assert.ok(
        fs.existsSync(
          path.join(tmpResultsDir, "BlockBid_Capstone_Test_Cases.xlsx")
        )
      );
      const rawFiles = fs
        .readdirSync(path.join(tmpResultsDir, "raw"))
        .sort();
      assert.deepEqual(rawFiles, [
        "backend-results.json",
        "contracts-results.json",
        "playwright-results.json",
        "web-api-results.json",
      ]);

      const summaryMd = fs.readFileSync(
        path.join(tmpResultsDir, "summary.md"),
        "utf8"
      );
      assert.equal(summaryMd.includes("\x1b["), false);
      assert.match(summaryMd, /TC-AUD-01/);
      assert.match(summaryMd, /Call log:/); // Full details kept in summary.md

      const archivedResults = JSON.parse(
        fs.readFileSync(path.join(tmpResultsDir, "results.json"), "utf8")
      );
      assert.equal(archivedResults.summary.passed, 2);
      assert.equal(archivedResults.summary.failed, 3);

      // Run 2 (Idempotency check on already-updated workbook)
      await updateTestResults({
        repoRoot: REPO_ROOT,
        workbookPath: tmpWorkbook,
        outputWorkbookPath: tmpWorkbook,
        reportsDir: tmpReportsDir,
        testResultsDir: tmpResultsDir,
      });

      const idempZip = await JSZip.loadAsync(fs.readFileSync(tmpWorkbook));
      const idempSstXml = await idempZip
        .file("xl/sharedStrings.xml")
        .async("string");
      const idempAttrs = idempSstXml.match(
        /<sst\b[^>]*\bcount="(\d+)"[^>]*\buniqueCount="(\d+)"/
      );
      assert.equal(idempAttrs[1], sstAttrs[1]);
      assert.equal(idempAttrs[2], sstAttrs[2]);
      assert.equal(
        await idempZip.file("xl/worksheets/sheet1.xml").async("string"),
        updatedSheet1Xml
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handles missing layer reports, self-closing H cells, and absent H cells gracefully", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "blockbid-missing-layer-")
    );
    try {
      const tmpWorkbook = path.join(tmpDir, "test.xlsx");
      const tmpReportsDir = path.join(tmpDir, "reports");
      const tmpResultsDir = path.join(tmpDir, "test-results");
      fs.mkdirSync(tmpReportsDir, { recursive: true });
      fs.mkdirSync(path.join(tmpResultsDir, "raw"), { recursive: true });
      // Seed stale file in raw/ to ensure stale files for missing layers are cleaned up
      fs.writeFileSync(
        path.join(tmpResultsDir, "raw", "backend-results.json"),
        "[]"
      );

      // Create synthetic workbook with self-closing H2 and absent H3
      const origZip = await JSZip.loadAsync(fs.readFileSync(TEMPLATE_XLSX_PATH));
      let s1 = await origZip.file("xl/worksheets/sheet1.xml").async("string");
      s1 = s1.replace(
        '<c r="H2" s="2" t="s"><v>15</v></c>',
        '<c r="H2" s="2"/>'
      );
      s1 = s1.replace('<c r="H3" s="2" t="s"><v>15</v></c>', "");
      origZip.file("xl/worksheets/sheet1.xml", s1);
      const patchedBuf = await origZip.generateAsync({ type: "nodebuffer" });
      fs.writeFileSync(tmpWorkbook, patchedBuf);

      // Only write contracts & web-api; leave backend & playwright missing
      fs.writeFileSync(
        path.join(tmpReportsDir, "contracts-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-RBAC-01"],
            title: "[TC-RBAC-01] check",
            status: "passed",
            error: null,
            durationMs: 10,
          },
        ])
      );
      fs.writeFileSync(
        path.join(tmpReportsDir, "web-api-results.json"),
        JSON.stringify([
          {
            tcIds: ["TC-RBAC-02"],
            title: "[TC-RBAC-02] api",
            status: "failed",
            error: "401 expected",
            durationMs: 11,
          },
        ])
      );

      const res = await updateTestResults({
        repoRoot: REPO_ROOT,
        workbookPath: tmpWorkbook,
        outputWorkbookPath: tmpWorkbook,
        reportsDir: tmpReportsDir,
        testResultsDir: tmpResultsDir,
      });

      const backendLayer = res.layers.find((l) => l.name === "backend");
      const playwrightLayer = res.layers.find((l) => l.name === "playwright");
      assert.equal(backendLayer.present, false);
      assert.equal(backendLayer.status, "missing");
      assert.equal(playwrightLayer.present, false);

      assert.equal(
        fs.existsSync(path.join(tmpResultsDir, "raw", "backend-results.json")),
        false
      );

      const outZip = await JSZip.loadAsync(fs.readFileSync(tmpWorkbook));
      const outStrings = parseSharedStrings(
        await outZip.file("xl/sharedStrings.xml").async("string")
      );
      const outRows = parseSheetCells(
        await outZip.file("xl/worksheets/sheet1.xml").async("string")
      );
      assert.equal(outRows.get(2).get("H2").style, "2");
      assert.match(outStrings[Number(outRows.get(2).get("H2").value)], /^Passed/);
      assert.equal(outRows.get(3).get("H3").style, "2");
      assert.match(outStrings[Number(outRows.get(3).get("H3").value)], /^Failed/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
