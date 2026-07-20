import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const report = JSON.parse(await readFile("data/processed/report.json", "utf8"));
const corpus = (await readFile("data/processed/corpus.jsonl", "utf8")).trim().split(/\r?\n/).map(JSON.parse);
const onlineManifest = JSON.parse(await readFile("data/external/online-sources.json", "utf8"));

test("cleaning produces a non-empty, held-out corpus", () => {
  assert.ok(report.totals.accepted > 50_000);
  assert.ok(report.totals.evaluation > 1_000);
  assert.equal(report.totals.accepted, report.totals.train + report.totals.evaluation);
});

test("accepted corpus is normalized and duplicate-free", () => {
  const fingerprints = new Set();
  for (const row of corpus) {
    assert.equal(row.text, row.text.trim());
    assert.doesNotMatch(row.text, /êžŒ|â€|�/);
    const fingerprint = createHash("sha1").update(row.text.toLowerCase().replace(/[^a-zà-ž0-9']+/giu, " ").trim()).digest("hex");
    assert.equal(fingerprints.has(fingerprint), false);
    fingerprints.add(fingerprint);
  }
});

test("raw source files remain represented", () => {
  const sources = new Set(corpus.map((row) => row.source));
  for (const source of ["data1.txt", "data2.txt", "data3.txt", "data4.txt"]) assert.ok(sources.has(source));
});

test("online corpus has explicit reusable licenses and provenance", () => {
  assert.ok(onlineManifest.totalRecords >= 90);
  for (const source of onlineManifest.sources) {
    assert.match(source.license, /CC0|CC-BY-SA/);
    assert.match(source.url, /^https:\/\//);
  }
});
