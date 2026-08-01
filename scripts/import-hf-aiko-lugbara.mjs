import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const DATASET = "AikoGraphics/LugbaraDictionary";
const REVISION = "dd9b28dcef1ee3717a54c036bd7f4f6722f16281";
const TRANSLATION_FILE = "Lugbara to English Translations by Aiko.csv";
const DICTIONARY_FILE = "Aiko's Lugbara Dictionary (since 2016).txt";
const sourceUrl = (file) => `https://huggingface.co/datasets/${DATASET}/resolve/${REVISION}/${encodeURIComponent(file)}`;
const OUTPUT = path.join(process.cwd(), "data", "external", "hf-aiko-lugbara.jsonl");
const REPORT = path.join(process.cwd(), "data", "external", "hf-aiko-lugbara-report.json");
const ENGLISH_ONLY = new Set("the and that this these those with from into have has was were will would should could what when where which who why how first second introduction parameters classes vocabulary numbers books colour verb menu contents english".split(" "));
const RELIGIOUS = new Set("god jesus christ lord heaven bible biblical prayer commandment commandments gospel church faith religion mungu adro yesu kristo baibulu dini kanisa".split(" "));
const PROMOTIONAL = /aikographics|blogspot|https?:|www\.|copyright|all rights|phone|whatsapp|\+256|extended version/i;

function normalize(value) {
  return value.normalize("NFKC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}
function words(value) { return value.toLowerCase().match(/[\p{L}\p{M}']+/gu) ?? []; }
function inspectPair(lugbara, english) {
  const lugbaraWords = words(lugbara); const englishWords = words(english);
  if (!lugbaraWords.length || !englishWords.length) return "empty_side";
  if (lugbara.length > 500 || english.length > 500) return "too_long";
  if (PROMOTIONAL.test(`${lugbara} ${english}`)) return "promotional";
  if ([...lugbaraWords, ...englishWords].some((word) => RELIGIOUS.has(word))) return "religious";
  const englishHits = lugbaraWords.filter((word) => ENGLISH_ONLY.has(word)).length;
  if (englishHits >= 2 && englishHits / lugbaraWords.length > 0.25) return "english_left";
  if (!/[a-zà-ž]/iu.test(lugbara) || !/[a-z]/i.test(english)) return "invalid_script";
  if (/^(parameters?|lugbara|english|vocabulary|introduction)$/i.test(lugbara)) return "header";
  return null;
}

async function main() {
  const fetchSource = async (file) => {
    const response = await fetch(sourceUrl(file), { headers: { "User-Agent": "Anguzu-Dataset-Importer/1.0" } });
    if (!response.ok) throw new Error(`Hugging Face returned ${response.status} for ${file}`);
    return response.text();
  };
  const [raw, dictionaryRaw] = await Promise.all([fetchSource(TRANSLATION_FILE), fetchSource(DICTIONARY_FILE)]);
  const checksums = {
    [TRANSLATION_FILE]: createHash("sha256").update(raw).digest("hex"),
    [DICTIONARY_FILE]: createHash("sha256").update(dictionaryRaw).digest("hex"),
  };
  const rows = raw.split(/\r?\n/);
  const marker = rows.findIndex((row) => /LUGBARA\s*\^\s*ENGLISH/i.test(row));
  if (marker < 0) throw new Error("The expected LUGBARA ^ENGLISH table was not found");
  const accepted = []; const rejected = {}; const seen = new Set();
  const addPair = (lugbara, english, kind, quality) => {
    const reason = inspectPair(lugbara, english);
    if (reason) { rejected[reason] = (rejected[reason] ?? 0) + 1; return; }
    const key = `${lugbara.toLowerCase()}\u0000${english.toLowerCase()}`;
    if (seen.has(key)) { rejected.duplicate = (rejected.duplicate ?? 0) + 1; return; }
    seen.add(key);
    accepted.push({ text: `Lugbara word or phrase: ${lugbara}. English meaning: ${english}.`, source: `Aiko's Lugbara Dictionary ${kind} (Hugging Face, revision ${REVISION.slice(0, 12)})`, quality, license: "Creative Commons (generic HF metadata; preserve attribution)", url: `https://huggingface.co/datasets/${DATASET}` });
  };
  for (const row of rows.slice(marker + 1)) {
    const separator = row.indexOf("^"); if (separator < 1) continue;
    const lugbara = normalize(row.slice(0, separator)); const english = normalize(row.slice(separator + 1));
    addPair(lugbara, english, "translations", 0.92);
  }
  for (const rawLine of dictionaryRaw.split(/\r?\n/)) {
    const line = normalize(rawLine);
    const match = line.match(/^([^()]{1,64})\s+\(([^)]{1,40})\)\s+(.+)$/u);
    if (!match) continue;
    const lugbara = normalize(match[1]);
    // Lowercase headwords avoid personal names, place names, organisations,
    // months, and other encyclopedic material mixed into the dictionary.
    if (lugbara[0] !== lugbara[0]?.toLocaleLowerCase("en") || /\d/.test(lugbara)) {
      rejected.proper_or_numbered = (rejected.proper_or_numbered ?? 0) + 1;
      continue;
    }
    const partOfSpeech = normalize(match[2]);
    if (!/^(?:n|v|adj|adv|interj|prep|conj|pron|det|abbr|phr|adjectival|aux|excl)/i.test(partOfSpeech)) continue;
    const english = normalize(match[3].split(/\s+eg\s+|\/\//i)[0]).slice(0, 300).replace(/[.;,:]+$/, "");
    addPair(lugbara, english, "headwords", 0.84);
  }
  if (accepted.length < 100) throw new Error(`Filter retained unexpectedly few records: ${accepted.length}`);
  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, `${accepted.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
  await writeFile(REPORT, `${JSON.stringify({ generatedAt: new Date().toISOString(), dataset: DATASET, revision: REVISION, sourceFiles: [TRANSLATION_FILE, DICTIONARY_FILE], sourceSha256: checksums, license: "cc (as declared in Hugging Face metadata; exact CC variant unspecified)", accepted: accepted.length, rejected, policy: "Retrieval pairs only; religious, promotional, malformed, English-left, proper-name, numbered, and duplicate rows excluded. Direct translations have higher confidence than parsed headwords." }, null, 2)}\n`, "utf8");
  console.log(`Imported ${accepted.length} verified Lugbara-English pairs; rejected ${Object.values(rejected).reduce((a, b) => a + b, 0)} rows.`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
