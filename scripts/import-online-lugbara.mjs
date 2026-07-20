import { inflateRawSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const outputDir = path.join(root, "data", "external");
const outputPath = path.join(outputDir, "online-lugbara.jsonl");
const manifestPath = path.join(outputDir, "online-sources.json");
const PANLEX_ARCHIVE = "https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/panlex_swadesh.zip";
const WIKTIONARY_API = "https://en.wiktionary.org/w/api.php";
const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Anguzu-Lugbara-Corpus/1.0 (licensed linguistic data importer)" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const declaredSize = Number(response.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_DOWNLOAD_BYTES) throw new Error(`Download exceeds ${MAX_DOWNLOAD_BYTES} bytes: ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_DOWNLOAD_BYTES) throw new Error(`Download exceeds ${MAX_DOWNLOAD_BYTES} bytes: ${url}`);
  return buffer;
}

function zipEntries(archive) {
  let eocd = -1;
  for (let index = archive.length - 22; index >= Math.max(0, archive.length - 65_557); index -= 1) {
    if (archive.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd < 0) throw new Error("Invalid ZIP: end record not found");
  const count = archive.readUInt16LE(eocd + 10);
  let cursor = archive.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Invalid ZIP central directory");
    const method = archive.readUInt16LE(cursor + 10);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const expectedSize = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const commentLength = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    const localNameLength = archive.readUInt16LE(localOffset + 26);
    const localExtraLength = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = archive.subarray(dataStart, dataStart + compressedSize);
    const value = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
    if (value && value.length === expectedSize) entries.set(name, value);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function conceptLines(value, expected) {
  const lines = value.toString("utf8").replace(/\r/g, "").split("\n");
  return lines.slice(0, expected).map((line) => line.split("\t").map((term) => term.trim()).filter(Boolean));
}

function panlexRecords(entries) {
  const list = "swadesh110";
  const lugbara = entries.get(`panlex_swadesh/${list}/lgg-000.txt`);
  const english = entries.get(`panlex_swadesh/${list}/eng-000.txt`);
  if (!lugbara || !english) throw new Error("PanLex archive does not contain the expected Lugbara/English Swadesh files");
  const lugbaraConcepts = conceptLines(lugbara, 110);
  const englishConcepts = conceptLines(english, 110);
  return lugbaraConcepts.flatMap((terms, index) => {
    if (!terms.length || !englishConcepts[index]?.length) return [];
    return [{
      text: `Lugbara word or phrase: ${terms.join(", ")}. English meaning: ${englishConcepts[index].join(", ")}.`,
      source: "PanLex Swadesh 110 (CC0-1.0)",
      quality: 0.99,
      url: "https://dev.panlex.org/panlex-swadesh-corpus/",
      license: "CC0-1.0",
    }];
  });
}

function cleanWikiDefinition(value) {
  return value
    .replace(/<!--.*?-->/gs, " ")
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function wiktionaryRecords() {
  const params = new URLSearchParams({ action: "parse", page: "yǐ", prop: "wikitext", format: "json", origin: "*" });
  const response = await fetch(`${WIKTIONARY_API}?${params}`, {
    headers: { "User-Agent": "Anguzu-Lugbara-Corpus/1.0 (licensed linguistic data importer)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Wiktionary request failed (${response.status})`);
  const payload = await response.json();
  const wikitext = payload?.parse?.wikitext?.["*"];
  if (typeof wikitext !== "string") return [];
  const section = wikitext.match(/==Lugbara==([\s\S]*?)(?=\n==[^=]|$)/)?.[1] ?? "";
  const definition = section.match(/^#(?![#*:])\s*(.+)$/m)?.[1];
  if (!definition) return [];
  return [{
    text: `Lugbara word: yǐ. English meaning: ${cleanWikiDefinition(definition)}.`,
    source: "English Wiktionary Lugbara (CC BY-SA 4.0)",
    quality: 0.96,
    url: "https://en.wiktionary.org/wiki/y%C7%90#Lugbara",
    license: "CC-BY-SA-4.0",
  }];
}

function fingerprint(record) {
  return record.text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

async function main() {
  const archive = await fetchBuffer(PANLEX_ARCHIVE);
  const panlex = panlexRecords(zipEntries(archive));
  const wiktionary = await wiktionaryRecords().catch((error) => {
    console.warn(`Wiktionary import skipped: ${error instanceof Error ? error.message : "unknown error"}`);
    return [];
  });
  const seen = new Set();
  const records = [...panlex, ...wiktionary].filter((record) => {
    const key = fingerprint(record);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const generatedAt = new Date().toISOString();
  const manifest = {
    generatedAt,
    policy: "Only sources with an explicit reusable license are imported. Copyright-only and unclear-license sites are excluded.",
    sources: [
      { name: "PanLex Swadesh Corpora", license: "CC0-1.0", url: "https://dev.panlex.org/panlex-swadesh-corpus/", records: panlex.length },
      { name: "English Wiktionary Lugbara", license: "CC-BY-SA-4.0", url: "https://en.wiktionary.org/wiki/Category:Lugbara_lemmas", records: wiktionary.length },
    ],
    totalRecords: records.length,
  };
  await mkdir(outputDir, { recursive: true });
  await Promise.all([
    writeFile(outputPath, `${records.map((record) => JSON.stringify(record)).join("\n")}\n`, "utf8"),
    writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8"),
  ]);
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
