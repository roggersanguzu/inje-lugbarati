import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const inputPath = path.join(process.cwd(), "data", "external", "asjp-lugbara.json");
const outputPath = path.join(process.cwd(), "data", "external", "asjp-lugbara-glossary.jsonl");
const payload = JSON.parse(await readFile(inputPath, "utf8"));

const entries = String(payload.txt || "")
  .split(/\r?\n/)
  .flatMap((line) => {
    const match = line.match(/^\d+\s+(.+?)\t(.+?)\s*\/\/$/);
    if (!match) return [];
    const meaning = match[1].trim();
    const forms = match[2]
      .split(",")
      .map((form) => form.trim())
      // ASJP transcription symbols are useful for comparison but are not the
      // project's standard Lugbarati orthography, so only plain forms enter RAG.
      .filter((form) => /^[\p{L}\p{M}' -]+$/u.test(form));
    if (!forms.length) return [];
    return [{
      text: `English meaning: ${meaning}. Lugbara form: ${forms.join(", ")}.`,
      source: "ASJP Lugbara wordlist (CC BY 4.0)",
      quality: 0.9,
    }];
  });

await writeFile(outputPath, entries.length ? `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n` : "", "utf8");
console.log(JSON.stringify({ imported: entries.length, output: outputPath }, null, 2));
