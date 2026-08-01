import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const input = path.join(root, "data", "processed", "train.jsonl");
const outputDir = path.join(root, "data", "training");
const output = path.join(outputDir, "train-balanced.jsonl");
const reportPath = path.join(outputDir, "report.json");
const MAX_BIBLE_SHARE = 0.15;

function rank(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function main() {
  const rows = (await readFile(input, "utf8")).split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const bible = rows.filter((row) => row.source === "data1.txt").sort((a, b) => rank(a.text).localeCompare(rank(b.text)));
  const everyday = rows.filter((row) => row.source !== "data1.txt");
  // bible / (bible + everyday) <= configured share
  const bibleLimit = Math.floor((MAX_BIBLE_SHARE * everyday.length) / (1 - MAX_BIBLE_SHARE));
  const selectedBible = bible.slice(0, bibleLimit);
  const selected = [...everyday, ...selectedBible].sort((a, b) => rank(a.text).localeCompare(rank(b.text)));
  const bySource = selected.reduce((counts, row) => {
    counts[row.source] = (counts[row.source] ?? 0) + 1;
    return counts;
  }, {});
  const report = {
    generatedAt: new Date().toISOString(),
    inputRecords: rows.length,
    outputRecords: selected.length,
    bibleRecordsAvailable: bible.length,
    bibleRecordsSelected: selectedBible.length,
    bibleShare: Number((selectedBible.length / selected.length).toFixed(4)),
    maximumBibleShare: MAX_BIBLE_SHARE,
    excludedRetrievalOnlySources: ["AikoGraphics/LugbaraDictionary (license variant unspecified)"],
    bySource,
  };
  await mkdir(outputDir, { recursive: true });
  await writeFile(output, `${selected.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
