import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

export const LAYER_CONFIGS = [
  { name: "contracts", label: "Contracts", file: "contracts-results.json" },
  { name: "web-api", label: "Web API", file: "web-api-results.json" },
  { name: "backend", label: "Backend", file: "backend-results.json" },
  { name: "playwright", label: "Playwright", file: "playwright-results.json" },
];

const TC_ID_PATTERN = /\b(TC-[A-Z0-9-]+)\b/g;

export function stripAnsi(input) {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "");
}

export function sanitizeXmlText(input) {
  return stripAnsi(input).replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,
    ""
  );
}

export function escapeXml(input) {
  return sanitizeXmlText(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function unescapeXml(input) {
  return String(input ?? "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

export function summarizeError(error, maxLen = 110) {
  let clean = sanitizeXmlText(error);
  const callLogIdx = clean.indexOf("\nCall log:");
  if (callLogIdx !== -1) {
    clean = clean.slice(0, callLogIdx);
  }
  clean = clean.replace(/\s+/g, " ").trim();
  if (!clean) return "Test assertion failed";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

function extractEntryTcIds(entry) {
  if (Array.isArray(entry?.tcIds) && entry.tcIds.length > 0) {
    const out = [];
    const seen = new Set();
    for (const id of entry.tcIds) {
      const normalized = String(id ?? "").trim().toUpperCase();
      if (/^TC-[A-Z0-9-]+$/.test(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    }
    return out;
  }
  const title = String(entry?.title ?? "");
  const out = [];
  const seen = new Set();
  for (const m of title.matchAll(TC_ID_PATTERN)) {
    const normalized = m[1].toUpperCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

export function loadLayerReports(reportsDir, layerExecutionMetadata = {}) {
  const layers = [];
  const entriesByLayer = {};

  for (const cfg of LAYER_CONFIGS) {
    const filePath = path.join(reportsDir, cfg.file);
    const execMeta = layerExecutionMetadata?.[cfg.name] || {};
    const layerInfo = {
      name: cfg.name,
      label: cfg.label,
      file: cfg.file,
      filePath,
      present: false,
      status: "missing",
      parseError: null,
      exitCode:
        typeof execMeta.exitCode === "number" ? execMeta.exitCode : null,
      durationMs:
        typeof execMeta.durationMs === "number" ? execMeta.durationMs : null,
      execError: execMeta.error ? sanitizeXmlText(execMeta.error) : null,
      totalTests: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
    };

    let entries = [];
    let isFile = false;
    try {
      isFile = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    } catch {
      isFile = false;
    }

    if (isFile) {
      layerInfo.present = true;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (!Array.isArray(parsed)) {
          throw new Error("Expected top-level JSON array");
        }
        entries = parsed;
        layerInfo.totalTests = entries.length;
        for (const entry of entries) {
          const st = String(entry?.status ?? "").toLowerCase();
          if (st === "passed") layerInfo.passed += 1;
          else if (st === "skipped") layerInfo.skipped += 1;
          else layerInfo.failed += 1;
        }
        layerInfo.status = layerInfo.failed > 0 ? "failed" : "passed";
      } catch (err) {
        layerInfo.status = "invalid-json";
        layerInfo.parseError = err instanceof Error ? err.message : String(err);
      }
    }

    layers.push(layerInfo);
    entriesByLayer[cfg.name] = entries;
  }

  return { layers, entriesByLayer };
}

export function aggregateResults(tcRows, reportsByLayer) {
  const tcIndex = new Map();
  for (const row of tcRows) {
    tcIndex.set(row.tcId, row);
  }

  const untaggedFailures = [];
  const layerBucketsByTc = new Map();
  for (const row of tcRows) {
    const perLayer = {};
    for (const cfg of LAYER_CONFIGS) {
      perLayer[cfg.name] = {
        tests: [],
        passed: 0,
        failed: 0,
        skipped: 0,
        executed: 0,
        errors: [],
      };
    }
    layerBucketsByTc.set(row.tcId, perLayer);
  }

  for (const cfg of LAYER_CONFIGS) {
    const entries = Array.isArray(reportsByLayer?.[cfg.name])
      ? reportsByLayer[cfg.name]
      : [];

    for (const rawEntry of entries) {
      const statusRaw = String(rawEntry?.status ?? "failed").toLowerCase();
      const status =
        statusRaw === "passed"
          ? "passed"
          : statusRaw === "skipped"
            ? "skipped"
            : "failed";
      const cleanTitle = sanitizeXmlText(rawEntry?.title ?? "");
      const cleanError =
        status === "failed"
          ? sanitizeXmlText(rawEntry?.error || "Test failed without message")
          : null;
      const durationMs =
        typeof rawEntry?.durationMs === "number" ? rawEntry.durationMs : 0;
      const tcIds = extractEntryTcIds(rawEntry);
      const matchedKnown = tcIds.filter((id) => tcIndex.has(id));

      if (matchedKnown.length === 0) {
        if (status === "failed") {
          untaggedFailures.push({
            layer: cfg.name,
            tcIds: Array.isArray(rawEntry?.tcIds) ? rawEntry.tcIds : [],
            title: cleanTitle,
            status,
            error: cleanError,
            durationMs,
          });
        }
        continue;
      }

      for (const tcId of matchedKnown) {
        const bucket = layerBucketsByTc.get(tcId)[cfg.name];
        bucket.tests.push({
          title: cleanTitle,
          status,
          error: cleanError,
          durationMs,
        });
        if (status === "passed") {
          bucket.passed += 1;
          bucket.executed += 1;
        } else if (status === "skipped") {
          bucket.skipped += 1;
        } else {
          bucket.failed += 1;
          bucket.executed += 1;
          bucket.errors.push(cleanError);
        }
      }
    }
  }

  const testCases = [];
  let passedCases = 0;
  let failedCases = 0;
  let notExecutedCases = 0;

  for (const row of tcRows) {
    const perLayer = layerBucketsByTc.get(row.tcId);
    let totalPassed = 0;
    let totalFailed = 0;
    let totalSkipped = 0;
    const executedLayers = [];
    const failedLayers = [];

    for (const cfg of LAYER_CONFIGS) {
      const b = perLayer[cfg.name];
      totalPassed += b.passed;
      totalFailed += b.failed;
      totalSkipped += b.skipped;
      if (b.executed > 0) {
        executedLayers.push({ name: cfg.name, ...b });
      }
      if (b.failed > 0) {
        failedLayers.push({ name: cfg.name, ...b });
      }
    }

    let status;
    let excelValue;

    if (totalFailed > 0) {
      status = "Failed";
      failedCases += 1;
      const layerNames = failedLayers.map((l) => l.name).join(", ");
      const snippets = failedLayers
        .map((l) => `${l.name}: ${summarizeError(l.errors[0], 95)}`)
        .join("; ");
      const rawExcel = `Failed — [${layerNames}] ${snippets}`;
      excelValue =
        rawExcel.length > 240
          ? `${rawExcel.slice(0, 237).trimEnd()}...`
          : rawExcel;
    } else if (totalPassed > 0) {
      status = "Passed";
      passedCases += 1;
      const parts = executedLayers.map(
        (l) => `${l.name}: ${l.passed}/${l.executed}`
      );
      excelValue = `Passed — [${parts.join(", ")}]`;
    } else {
      status = "Not Executed";
      notExecutedCases += 1;
      excelValue = "Not Executed";
    }

    testCases.push({
      row: row.row,
      tcId: row.tcId,
      category: row.category,
      title: row.title,
      status,
      excelValue,
      passedCount: totalPassed,
      failedCount: totalFailed,
      skippedCount: totalSkipped,
      layers: perLayer,
    });
  }

  return {
    summary: {
      totalCases: tcRows.length,
      passed: passedCases,
      failed: failedCases,
      notExecuted: notExecutedCases,
    },
    testCases,
    untaggedFailures,
  };
}

function parseSharedStringsXml(sstXml) {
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

function resolveCellText(cellXml, sharedStrings) {
  if (!cellXml) return "";
  const typeMatch = cellXml.match(/\bt="([^"]*)"/);
  const cellType = typeMatch ? typeMatch[1] : "";
  if (cellType === "inlineStr") {
    const parts = [];
    for (const tMatch of cellXml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) {
      parts.push(unescapeXml(tMatch[1]));
    }
    return parts.join("");
  }
  const vMatch = cellXml.match(/<v>([\s\S]*?)<\/v>/);
  if (!vMatch) return "";
  if (cellType === "s") {
    const idx = Number(vMatch[1]);
    return sharedStrings[idx] ?? "";
  }
  return unescapeXml(vMatch[1]);
}

async function resolveTestCasesSheetPath(zip) {
  const defaultPath = "xl/worksheets/sheet1.xml";
  const workbookFile = zip.file("xl/workbook.xml");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  if (!workbookFile || !relsFile) return defaultPath;

  const workbookXml = await workbookFile.async("string");
  const relsXml = await relsFile.async("string");

  let rId = null;
  for (const sheetMatch of workbookXml.matchAll(/<sheet\b([^>]*)>/g)) {
    const attrs = sheetMatch[1];
    if (/\bname=["']Test Cases["']/i.test(attrs)) {
      const rIdMatch = attrs.match(/\br:id=["']([^"']+)["']/);
      if (rIdMatch) {
        rId = rIdMatch[1];
        break;
      }
    }
  }
  if (!rId) return defaultPath;

  const escapedRId = rId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const relRegex1 = new RegExp(
    `<Relationship\\b[^>]*\\bId=["']${escapedRId}["'][^>]*\\bTarget=["']([^"']+)["']`
  );
  const relRegex2 = new RegExp(
    `<Relationship\\b[^>]*\\bTarget=["']([^"']+)["'][^>]*\\bId=["']${escapedRId}["']`
  );
  const relMatch = relsXml.match(relRegex1) || relsXml.match(relRegex2);
  if (!relMatch) return defaultPath;

  const target = relMatch[1].replace(/^\/+/, "");
  if (target.startsWith("xl/")) return target;
  return `xl/${target}`;
}

export async function readWorkbookTestCases(xlsxBuffer) {
  const zip = await JSZip.loadAsync(xlsxBuffer);
  const sstFile = zip.file("xl/sharedStrings.xml");
  if (!sstFile) {
    throw new Error("Workbook missing xl/sharedStrings.xml");
  }
  const sstXml = await sstFile.async("string");
  const sharedStrings = parseSharedStringsXml(sstXml);
  const sheetPath = await resolveTestCasesSheetPath(zip);
  const sheetFile = zip.file(sheetPath);
  if (!sheetFile) {
    throw new Error(`Workbook missing worksheet ${sheetPath}`);
  }
  const sheetXml = await sheetFile.async("string");

  const tcRows = [];
  for (const rowMatch of sheetXml.matchAll(
    /<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g
  )) {
    const rowNum = Number(rowMatch[1]);
    if (rowNum < 2) continue;
    const rowBody = rowMatch[2];

    const getColText = (colLetter) => {
      const cellRegex = new RegExp(
        `<c\\b[^>]*\\br="${colLetter}${rowNum}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)`
      );
      const cellMatch = rowBody.match(cellRegex);
      return cellMatch ? resolveCellText(cellMatch[0], sharedStrings).trim() : "";
    };

    const tcId = getColText("A");
    if (!/^TC-[A-Z0-9-]+$/.test(tcId)) continue;

    tcRows.push({
      row: rowNum,
      tcId,
      category: getColText("B"),
      title: getColText("C"),
    });
  }

  return {
    zip,
    sstXml,
    sharedStrings,
    sheetPath,
    sheetXml,
    tcRows,
  };
}

function getDefaultColumnStyle(sheetXml, colIndex, fallback = "2") {
  for (const colMatch of sheetXml.matchAll(/<col\b([^>]*)\/?>/g)) {
    const attrs = colMatch[1];
    const minM = attrs.match(/\bmin="(\d+)"/);
    const maxM = attrs.match(/\bmax="(\d+)"/);
    const styleM = attrs.match(/\bstyle="([^"]+)"/);
    if (minM && maxM && styleM) {
      const min = Number(minM[1]);
      const max = Number(maxM[1]);
      if (colIndex >= min && colIndex <= max) {
        return styleM[1];
      }
    }
  }
  return fallback;
}

function colLettersToNumber(letters) {
  let num = 0;
  for (const ch of letters) {
    num = num * 26 + (ch.charCodeAt(0) - 64);
  }
  return num;
}

function setRowCellToSharedString(rowXml, rowNum, colLetter, strIdx, defaultStyle) {
  const cellRef = `${colLetter}${rowNum}`;
  const targetColNum = colLettersToNumber(colLetter);
  const existingCellRegex = new RegExp(
    `<c\\b([^>]*?\\br="${cellRef}"[^>]*?)\\s*(?:\\/>|>[\\s\\S]*?<\\/c>)`
  );

  const match = rowXml.match(existingCellRegex);
  if (match) {
    const cleanedAttrs = match[1]
      .replace(/\/$/, "")
      .replace(/\s*\bt="[^"]*"/g, "")
      .trim();
    const replacement = `<c ${cleanedAttrs} t="s"><v>${strIdx}</v></c>`;
    return rowXml.replace(existingCellRegex, () => replacement);
  }

  // Cell does not exist yet: insert in column order before any higher column or </row>
  const newCell = `<c r="${cellRef}" s="${defaultStyle}" t="s"><v>${strIdx}</v></c>`;
  const rowCloseIdx = rowXml.lastIndexOf("</row>");
  if (rowCloseIdx === -1) return rowXml;

  for (const cm of rowXml.matchAll(
    new RegExp(`<c\\b[^>]*\\br="([A-Z]+)${rowNum}"`, "g")
  )) {
    if (colLettersToNumber(cm[1]) > targetColNum) {
      const insertPos = cm.index;
      return (
        rowXml.slice(0, insertPos) + newCell + rowXml.slice(insertPos)
      );
    }
  }

  return (
    rowXml.slice(0, rowCloseIdx) + newCell + rowXml.slice(rowCloseIdx)
  );
}

function updateSharedStringsXml(sstXml, sharedStrings, appendedRawXmlList) {
  if (appendedRawXmlList.length === 0) {
    return sstXml;
  }

  const sstOpenMatch = sstXml.match(/<sst\b([^>]*?)(?:\/>|>)/);
  if (!sstOpenMatch) {
    throw new Error("Invalid xl/sharedStrings.xml: missing <sst> root element");
  }

  const origAttrs = sstOpenMatch[1].replace(/\/$/, "");
  const countMatch = origAttrs.match(/\bcount="(\d+)"/);
  const origCount = countMatch ? Number(countMatch[1]) : sharedStrings.length - appendedRawXmlList.length;

  const newUniqueCount = sharedStrings.length;
  const newCount = Math.max(
    origCount + appendedRawXmlList.length,
    newUniqueCount
  );

  let updatedAttrs = origAttrs;
  if (/\bcount="\d+"/.test(updatedAttrs)) {
    updatedAttrs = updatedAttrs.replace(/\bcount="\d+"/, `count="${newCount}"`);
  } else {
    updatedAttrs = `${updatedAttrs} count="${newCount}"`;
  }
  if (/\buniqueCount="\d+"/.test(updatedAttrs)) {
    updatedAttrs = updatedAttrs.replace(
      /\buniqueCount="\d+"/,
      `uniqueCount="${newUniqueCount}"`
    );
  } else {
    updatedAttrs = `${updatedAttrs} uniqueCount="${newUniqueCount}"`;
  }

  const appendedBlock = appendedRawXmlList.join("");
  if (sstOpenMatch[0].endsWith("/>")) {
    return sstXml.replace(
      sstOpenMatch[0],
      () => `<sst${updatedAttrs}>${appendedBlock}</sst>`
    );
  }

  let updatedXml = sstXml.replace(
    sstOpenMatch[0],
    () => `<sst${updatedAttrs}>`
  );
  const closeIdx = updatedXml.lastIndexOf("</sst>");
  if (closeIdx === -1) {
    throw new Error("Invalid xl/sharedStrings.xml: missing </sst>");
  }
  updatedXml =
    updatedXml.slice(0, closeIdx) + appendedBlock + updatedXml.slice(closeIdx);
  return updatedXml;
}

export async function updateWorkbookBuffer(xlsxBuffer, testCases) {
  const { zip, sstXml, sharedStrings, sheetPath, sheetXml } =
    await readWorkbookTestCases(xlsxBuffer);

  const textToIndex = new Map();
  for (let i = 0; i < sharedStrings.length; i++) {
    if (!textToIndex.has(sharedStrings[i])) {
      textToIndex.set(sharedStrings[i], i);
    }
  }

  const appendedRawXmlList = [];
  const getOrAddStringIndex = (value) => {
    const clean = sanitizeXmlText(value);
    if (textToIndex.has(clean)) {
      return textToIndex.get(clean);
    }
    const idx = sharedStrings.length;
    sharedStrings.push(clean);
    textToIndex.set(clean, idx);
    appendedRawXmlList.push(
      `<si><t xml:space="preserve">${escapeXml(clean)}</t></si>`
    );
    return idx;
  };

  const defaultColHStyle = getDefaultColumnStyle(sheetXml, 8, "2");
  let nextSheetXml = sheetXml;

  for (const tc of testCases) {
    const strIdx = getOrAddStringIndex(tc.excelValue);
    const rowRegex = new RegExp(
      `<row\\b[^>]*\\br="${tc.row}"[^>]*>[\\s\\S]*?<\\/row>`
    );
    const rowMatch = nextSheetXml.match(rowRegex);
    if (!rowMatch) continue;
    const updatedRow = setRowCellToSharedString(
      rowMatch[0],
      tc.row,
      "H",
      strIdx,
      defaultColHStyle
    );
    if (updatedRow !== rowMatch[0]) {
      nextSheetXml = nextSheetXml.replace(rowRegex, () => updatedRow);
    }
  }

  const nextSstXml = updateSharedStringsXml(
    sstXml,
    sharedStrings,
    appendedRawXmlList
  );

  zip.file("xl/sharedStrings.xml", nextSstXml);
  zip.file(sheetPath, nextSheetXml);

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

function escapeMarkdownCell(text) {
  return sanitizeXmlText(text).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function formatLayerCell(layerState, layerInfo) {
  if (!layerInfo?.present) return "MISSING";
  if (layerInfo.status === "invalid-json") return "ERR (JSON)";
  if (!layerState || layerState.executed === 0) return "—";
  if (layerState.failed > 0) {
    return `FAIL (${layerState.passed}/${layerState.executed})`;
  }
  return `PASS (${layerState.passed}/${layerState.executed})`;
}

export function buildSummaryMarkdown(reportData) {
  const { generatedAt, summary, layers, testCases, untaggedFailures } =
    reportData;
  const layerMap = new Map(layers.map((l) => [l.name, l]));

  const lines = [];
  lines.push("# BlockBid Capstone Test Results Summary");
  lines.push("");
  lines.push(`- **Generated At:** ${generatedAt}`);
  lines.push(
    `- **Overall Test Cases:** ${summary.passed}/${summary.totalCases} Passed, ${summary.failed}/${summary.totalCases} Failed, ${summary.notExecuted}/${summary.totalCases} Not Executed`
  );
  lines.push("");

  lines.push("## Layer Summary");
  lines.push("");
  lines.push(
    "| Layer | Report File | Status | Passed | Failed | Skipped | Total | Duration (ms) | Exit Code |"
  );
  lines.push("|---|---|---|---:|---:|---:|---:|---:|---:|");
  for (const layer of layers) {
    const durationStr =
      typeof layer.durationMs === "number" ? String(layer.durationMs) : "—";
    const exitStr =
      typeof layer.exitCode === "number" ? String(layer.exitCode) : "—";
    lines.push(
      `| ${layer.label} (\`${layer.name}\`) | \`${layer.file}\` | ${layer.status} | ${layer.passed} | ${layer.failed} | ${layer.skipped} | ${layer.totalTests} | ${durationStr} | ${exitStr} |`
    );
  }
  lines.push("");

  const missingOrBroken = layers.filter(
    (l) => !l.present || l.status === "invalid-json"
  );
  if (missingOrBroken.length > 0) {
    lines.push("### Missing or Unreadable Layer Reports");
    lines.push("");
    for (const l of missingOrBroken) {
      const reason = !l.present
        ? "Report file missing"
        : `Invalid JSON (${l.parseError})`;
      lines.push(`- **${l.label}** (\`${l.file}\`): ${reason}`);
    }
    lines.push("");
  }

  lines.push("## 20-Test-Case Matrix");
  lines.push("");
  lines.push(
    "| TC ID | Category | Title | Contracts | Web API | Backend | Playwright | Overall Status |"
  );
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const tc of testCases) {
    const cCell = formatLayerCell(
      tc.layers.contracts,
      layerMap.get("contracts")
    );
    const wCell = formatLayerCell(
      tc.layers["web-api"],
      layerMap.get("web-api")
    );
    const bCell = formatLayerCell(tc.layers.backend, layerMap.get("backend"));
    const pCell = formatLayerCell(
      tc.layers.playwright,
      layerMap.get("playwright")
    );
    lines.push(
      `| \`${tc.tcId}\` | ${escapeMarkdownCell(tc.category)} | ${escapeMarkdownCell(tc.title)} | ${cCell} | ${wCell} | ${bCell} | ${pCell} | **${tc.status}** |`
    );
  }
  lines.push("");

  if (Array.isArray(untaggedFailures) && untaggedFailures.length > 0) {
    lines.push("## Untagged / Runner Failures");
    lines.push("");
    for (const uf of untaggedFailures) {
      lines.push(`- **${uf.layer}** — ${escapeMarkdownCell(uf.title)}`);
      lines.push("````text");
      lines.push(sanitizeXmlText(uf.error || "Unknown runner failure").replace(/````/g, "` ` ` `"));
      lines.push("````");
    }
    lines.push("");
  }

  const failedTcs = testCases.filter((tc) => tc.status === "Failed");
  lines.push("## Failed Test Cases — Full Details");
  lines.push("");
  if (failedTcs.length === 0) {
    lines.push("All executed test cases passed with zero failures.");
    lines.push("");
  } else {
    for (const tc of failedTcs) {
      const failingLayerNames = LAYER_CONFIGS.filter(
        (cfg) => tc.layers[cfg.name]?.failed > 0
      ).map((cfg) => cfg.name);
      lines.push(`### ${tc.tcId} — ${escapeMarkdownCell(tc.title)}`);
      lines.push("");
      lines.push(`- **Category:** ${escapeMarkdownCell(tc.category)}`);
      lines.push(
        `- **Failing Layer(s):** ${failingLayerNames.map((n) => `\`${n}\``).join(", ")}`
      );
      lines.push(`- **Excel Summary:** ${escapeMarkdownCell(tc.excelValue)}`);
      lines.push("");
      for (const cfg of LAYER_CONFIGS) {
        const layerData = tc.layers[cfg.name];
        if (!layerData || layerData.failed === 0) continue;
        for (const t of layerData.tests.filter((x) => x.status === "failed")) {
          lines.push(
            `**[${cfg.name}]** ${escapeMarkdownCell(t.title)} (${t.durationMs}ms)`
          );
          lines.push("");
          lines.push("````text");
          lines.push(
            sanitizeXmlText(t.error || "Test failed").replace(/````/g, "` ` ` `")
          );
          lines.push("````");
          lines.push("");
        }
      }
    }
  }

  return lines.join("\n");
}

function syncRawReports(layers, testResultsDir) {
  const rawDir = path.join(testResultsDir, "raw");
  fs.mkdirSync(rawDir, { recursive: true });

  for (const layer of layers) {
    const dest = path.join(rawDir, layer.file);
    if (layer.present) {
      fs.copyFileSync(layer.filePath, dest);
    } else if (fs.existsSync(dest)) {
      fs.unlinkSync(dest);
    }
  }
}

export async function updateTestResults(options = {}) {
  const repoRoot = options.repoRoot
    ? path.resolve(options.repoRoot)
    : DEFAULT_REPO_ROOT;
  const workbookPath = options.workbookPath
    ? path.resolve(options.workbookPath)
    : path.join(repoRoot, "BlockBid_Capstone_Test_Cases.xlsx");
  const outputWorkbookPath = options.outputWorkbookPath
    ? path.resolve(options.outputWorkbookPath)
    : workbookPath;
  const reportsDir = options.reportsDir
    ? path.resolve(options.reportsDir)
    : path.join(repoRoot, "reports");
  const testResultsDir = options.testResultsDir
    ? path.resolve(options.testResultsDir)
    : path.join(repoRoot, "test-results");
  const layerMetadata = options.layerMetadata || {};

  const xlsxBuffer = fs.readFileSync(workbookPath);
  const { tcRows } = await readWorkbookTestCases(xlsxBuffer);
  const { layers, entriesByLayer } = loadLayerReports(
    reportsDir,
    layerMetadata
  );
  const aggregated = aggregateResults(tcRows, entriesByLayer);

  const updatedBuffer = await updateWorkbookBuffer(
    xlsxBuffer,
    aggregated.testCases
  );

  fs.mkdirSync(path.dirname(outputWorkbookPath), { recursive: true });
  fs.writeFileSync(outputWorkbookPath, updatedBuffer);

  fs.mkdirSync(testResultsDir, { recursive: true });
  const archivedWorkbookPath = path.join(
    testResultsDir,
    "BlockBid_Capstone_Test_Cases.xlsx"
  );
  fs.writeFileSync(archivedWorkbookPath, updatedBuffer);

  syncRawReports(layers, testResultsDir);

  const reportData = {
    generatedAt: new Date().toISOString(),
    workbookPath: outputWorkbookPath,
    summary: aggregated.summary,
    layers: layers.map(({ filePath: _omit, ...rest }) => rest),
    testCases: aggregated.testCases,
    untaggedFailures: aggregated.untaggedFailures,
  };

  fs.writeFileSync(
    path.join(testResultsDir, "results.json"),
    `${JSON.stringify(reportData, null, 2)}\n`,
    "utf8"
  );
  fs.writeFileSync(
    path.join(testResultsDir, "summary.md"),
    `${buildSummaryMarkdown(reportData)}\n`,
    "utf8"
  );

  return reportData;
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  updateTestResults()
    .then((result) => {
      console.log(
        `[update-test-results] Updated workbook & test-results/: ${result.summary.passed}/${result.summary.totalCases} Passed, ${result.summary.failed} Failed, ${result.summary.notExecuted} Not Executed`
      );
    })
    .catch((err) => {
      console.error("[update-test-results] Failed:", err);
      process.exitCode = 1;
    });
}
