import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const sourceFiles = ["data1.txt", "data2.txt", "data3.txt", "data4.txt"];
const outputDir = path.join(root, "data", "processed");

const englishMarkers = new Set(
  "the and that this with from have your what when where which who why how means called adding mastering please school government minister coronavirus uganda english phrases bananas whiteants oclock pm morning today".split(
    " ",
  ),
);

const mojibake = new Map([
  ["êžŒ", "'"],
  ["â€™", "'"],
  ["â€˜", "'"],
  ["â€œ", '"'],
  ["â€", '"'],
  ["Â", ""],
]);

function normalizeText(input) {
  let text = input.normalize("NFKC");
  for (const [broken, fixed] of mojibake) text = text.split(broken).join(fixed);
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function words(text) {
  return text.toLowerCase().match(/[a-zà-ž']+/giu) ?? [];
}

function chunkLongLine(line, maxWords = 72) {
  const pieces = line
    .split(/(?<=[.!?])\s+|\s+(?=[A-Z][a-zà-ž']+\s)/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks = [];
  for (const piece of pieces) {
    const tokens = piece.split(/\s+/);
    if (tokens.length <= maxWords) {
      chunks.push(piece);
      continue;
    }
    for (let start = 0; start < tokens.length; start += maxWords) {
      chunks.push(tokens.slice(start, start + maxWords).join(" "));
    }
  }
  return chunks;
}

function inspect(text, source) {
  const tokens = words(text);
  const englishHits = tokens.filter((token) => englishMarkers.has(token)).length;
  const oddChars = (text.match(/[^a-zà-ž0-9'.,!?;:()\-\s"]/giu) ?? []).length;
  const mojibakeHits = (text.match(/êžŒ|â€|�/g) ?? []).length;
  const englishRatio = tokens.length ? englishHits / tokens.length : 1;
  const tooShort = tokens.length < 2;
  const tooLong = tokens.length > 110;
  const mixedLanguage = englishHits >= 2 && englishRatio > 0.08;
  const rejected = tooShort || tooLong || mojibakeHits > 0 || oddChars > 4 || mixedLanguage;
  const quality = Math.max(
    0,
    Math.min(
      1,
      0.98 - englishRatio * 2.5 - oddChars * 0.03 - (tokens.length < 4 ? 0.2 : 0),
    ),
  );
  return {
    source,
    text,
    words: tokens.length,
    quality: Number(quality.toFixed(3)),
    rejected,
    reasons: [
      tooShort && "too_short",
      tooLong && "too_long",
      mojibakeHits > 0 && "mojibake",
      oddChars > 4 && "unusual_characters",
      mixedLanguage && "mixed_english",
    ].filter(Boolean),
  };
}

function stableBucket(text) {
  return Number.parseInt(createHash("sha1").update(text).digest("hex").slice(0, 8), 16) % 100;
}

async function main() {
  const records = [];
  const sourceStats = {};
  for (const file of sourceFiles) {
    const sourcePath = path.join(root, "src", file);
    const raw = await readFile(sourcePath, "utf8");
    const rawLines = raw.split(/\r?\n/).filter((line) => line.trim());
    const candidates = rawLines.flatMap((line) => chunkLongLine(normalizeText(line)));
    sourceStats[file] = { bytes: Buffer.byteLength(raw), rawLines: rawLines.length, candidates: candidates.length };
    for (const candidate of candidates) records.push(inspect(candidate, file));
  }

  const saltPath = path.join(root, "data", "external", "salt-lugbara.jsonl");
  try {
    await access(saltPath);
    const raw = await readFile(saltPath, "utf8");
    const imported = raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((row) => typeof row.text === "string");
    const candidates = imported.flatMap((row) => chunkLongLine(normalizeText(row.text)));
    sourceStats["Sunbird/SALT"] = { bytes: Buffer.byteLength(raw), rawLines: imported.length, candidates: candidates.length };
    for (const candidate of candidates) records.push(inspect(candidate, "Sunbird/SALT"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const onlinePath = path.join(root, "data", "external", "online-lugbara.jsonl");
  try {
    await access(onlinePath);
    const raw = await readFile(onlinePath, "utf8");
    const imported = raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((row) => typeof row.text === "string" && typeof row.source === "string");
    sourceStats["licensed-online"] = { bytes: Buffer.byteLength(raw), rawLines: imported.length, candidates: imported.length };
    for (const row of imported) {
      // Licensed lexical rows are intentionally bilingual and may contain IPA
      // characters. Preserve each complete term/meaning pair instead of applying
      // monolingual sentence splitting and English-rejection heuristics.
      const checked = inspect(normalizeText(row.text), row.source);
      checked.quality = Number.isFinite(row.quality) ? row.quality : 0.9;
      checked.rejected = false;
      checked.reasons = [];
      records.push(checked);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const seen = new Set();
  const accepted = [];
  const rejected = [];
  let duplicates = 0;
  for (const record of records) {
    const key = record.text.toLocaleLowerCase("en").replace(/[^a-zà-ž0-9']+/giu, " ").trim();
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    (record.rejected ? rejected : accepted).push(record);
  }

  const train = accepted.filter((record) => stableBucket(record.text) >= 5);
  const evaluation = accepted.filter((record) => stableBucket(record.text) < 5);
  const report = {
    generatedAt: new Date().toISOString(),
    sources: sourceStats,
    totals: {
      candidates: records.length,
      accepted: accepted.length,
      rejected: rejected.length,
      duplicates,
      train: train.length,
      evaluation: evaluation.length,
      words: accepted.reduce((sum, record) => sum + record.words, 0),
    },
    rejectionReasons: rejected.flatMap((record) => record.reasons).reduce((acc, reason) => {
      acc[reason] = (acc[reason] ?? 0) + 1;
      return acc;
    }, {}),
    cautions: [
      "data1 is a domain-heavy biblical corpus and must not dominate instruction tuning.",
      "Monolingual text supports continued pretraining, not supervised chat fine-tuning by itself.",
      "Native-speaker review is required before publishing evaluation claims.",
      "Online data is restricted to explicitly reusable sources with recorded provenance.",
    ],
  };

  console.log(JSON.stringify(report, null, 2));
  if (process.argv.includes("--audit")) return;

  await mkdir(outputDir, { recursive: true });
  const jsonl = (items) => `${items.map((item) => JSON.stringify(item)).join("\n")}\n`;
  await Promise.all([
    writeFile(path.join(outputDir, "corpus.jsonl"), jsonl(accepted), "utf8"),
    writeFile(path.join(outputDir, "train.jsonl"), jsonl(train.map(({ text, source, quality }) => ({ text, source, quality }))), "utf8"),
    writeFile(path.join(outputDir, "eval.jsonl"), jsonl(evaluation.map(({ text, source, quality }) => ({ text, source, quality }))), "utf8"),
    writeFile(path.join(outputDir, "rejected.jsonl"), jsonl(rejected), "utf8"),
    writeFile(path.join(outputDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8"),
  ]);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
