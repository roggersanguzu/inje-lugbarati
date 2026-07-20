import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const inboxPath = path.resolve(process.env.ANGUZU_LEARNING_PATH || path.join(root, "data", "community", "inbox.jsonl"));
const learnedPath = path.resolve(process.env.ANGUZU_COMMUNITY_CORPUS_PATH || path.join(root, "data", "community", "learned.jsonl"));
const reportPath = path.join(path.dirname(learnedPath), "promotion-report.json");

const englishMarkers = new Set(
  "the and is are was were be to of in on for from with this that these those what when where why who how can could would should please tell explain give make help password phone email address".split(" "),
);
const lugbaraHints = new Set(
  "eri e'yo angu afa 'ba nyaku dria mini ovu nga ma mi emi mungu ayiko onyiru ngoni azini omve dri alia andru o'du".split(" "),
);
const sensitive = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?256|0)\d{9}\b/,
  /https?:\/\//i,
  /\b(?:password|passcode|pin|secret|token)\s*[:=]/i,
  /\b(?:\d[ -]*?){13,19}\b/,
];

function tokens(text) {
  return text.toLowerCase().match(/[\p{L}\p{M}']+/gu) || [];
}

function fingerprint(text) {
  return createHash("sha256")
    .update(text.toLowerCase().replace(/[^\p{L}\p{M}0-9']+/gu, " ").trim())
    .digest("hex");
}

function inspect(text) {
  const words = tokens(text);
  const englishHits = words.filter((word) => englishMarkers.has(word)).length;
  const lugbaraHits = words.filter((word) => lugbaraHints.has(word)).length;
  const uniqueRatio = new Set(words).size / Math.max(1, words.length);
  const reasons = [
    (words.length < 3 || words.length > 120) && "length",
    sensitive.some((pattern) => pattern.test(text)) && "sensitive",
    englishHits / Math.max(1, words.length) > 0.08 && "mixed_english",
    !(lugbaraHits || text.includes("'")) && "language_uncertain",
    words.length >= 8 && uniqueRatio < 0.45 && "repetition",
  ].filter(Boolean);
  return { accepted: reasons.length === 0, reasons, words: words.length };
}

async function readJsonl(file) {
  try {
    return (await readFile(file, "utf8")).split(/\r?\n/).filter(Boolean).flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

const [inbox, existing] = await Promise.all([readJsonl(inboxPath), readJsonl(learnedPath)]);
const seen = new Set(existing.filter((row) => typeof row.text === "string").map((row) => fingerprint(row.text)));
const promoted = [];
const rejected = {};

for (const record of inbox) {
  if (record?.consent !== true || typeof record.input !== "string") continue;
  const text = record.input.replace(/\s+/g, " ").trim();
  const audit = inspect(text);
  const key = fingerprint(text);
  if (seen.has(key)) continue;
  if (!audit.accepted) {
    for (const reason of audit.reasons) rejected[reason] = (rejected[reason] || 0) + 1;
    continue;
  }
  seen.add(key);
  promoted.push({ text, source: "community-opt-in", quality: 0.9, learnedAt: new Date().toISOString() });
}

const combined = [...existing, ...promoted];
await mkdir(path.dirname(learnedPath), { recursive: true });
await Promise.all([
  writeFile(learnedPath, combined.length ? `${combined.map((row) => JSON.stringify(row)).join("\n")}\n` : "", "utf8"),
  writeFile(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), queued: inbox.length, existing: existing.length, promoted: promoted.length, rejected }, null, 2)}\n`, "utf8"),
]);

console.log(JSON.stringify({ queued: inbox.length, existing: existing.length, promoted: promoted.length, rejected }, null, 2));
