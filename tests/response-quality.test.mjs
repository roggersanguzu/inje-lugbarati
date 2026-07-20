import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRetrievalQuery,
  cleanModelAnswer,
  fallbackAnswer,
  fastIntentAnswer,
  hasSevereRepetition,
  normalizeLugbaraSearchText,
  removeQueryEcho,
  retrieve,
  sanitizeMessages,
} from "../src/lib/anguzu.ts";
import { inspectCommunityText } from "../src/lib/community.ts";

test("detects repeated numbered answers and repeated phrases", () => {
  assert.equal(hasSevereRepetition("1. E'yo o'diru Lugbarani 2. E'yo o'diru Lugbarani 3. E'yo o'diru Lugbarani"), true);
  assert.equal(hasSevereRepetition("E'yo nzeza eri e'yo nzeza e'yo nzeza ma dria."), true);
});

test("keeps distinct lists and removes provider branding", () => {
  assert.equal(hasSevereRepetition("1. Iyi ovu afa. 2. Aci ovu afa. 3. Etu ovu afa."), false);
  assert.doesNotMatch(cleanModelAnswer("Anguzu Sunflower ni gamvata fe."), /Sunbird|Sunflower/i);
});

test("removes sentence-level question echoes", () => {
  assert.equal(
    removeQueryEcho("Bark omve Lugbarati ngoni? Omve bark omve Lugbarati ngoni?", "Afa bark omve Lugbarati ngoni?"),
    "",
  );
});

test("BM25 retrieval returns diverse grounding passages", async () => {
  const passages = await retrieve("E'yo Lugbarati o'diru towi imba ma dri.", 4);
  assert.ok(passages.length > 0);
  const sourceCounts = passages.reduce((counts, passage) => {
    counts.set(passage.source, (counts.get(passage.source) ?? 0) + 1);
    return counts;
  }, new Map());
  assert.ok([...sourceCounts.values()].every((count) => count <= 2));
});

test("informal spelling folds apostrophes, tone marks, and split words", () => {
  assert.equal(normalizeLugbaraSearchText("E’yo a'dí o'dú"), "eyo adi odu");
  assert.equal(normalizeLugbaraSearchText("E yo adi o du"), "eyo adi odu");
  assert.equal(normalizeLugbaraSearchText("Yẹ́sụ̃"), "yesu");
  assert.equal(fastIntentAnswer("Mi ru adi?"), fastIntentAnswer("Mi ru a'di?"));
});

test("retrieval query retains assistant context and weights the latest user turn", () => {
  const query = buildRetrievalQuery([
    { role: "user", content: "Arua i ngoa?" },
    { role: "assistant", content: "Arua ovu West Nile niria." },
    { role: "user", content: "Eri ewa Kampala dria?" },
  ]);
  assert.match(query, /Arua ovu West Nile/);
  assert.equal(query.match(/Eri ewa Kampala dria/g)?.length, 2);
});

test("long current messages retain their beginning, middle, ending, and final instruction", () => {
  const longText = `BEGIN ${"long Lugbara document ".repeat(3000)} FINAL INSTRUCTION`;
  const messages = sanitizeMessages([
    { role: "user", content: "Older question" },
    { role: "assistant", content: "Older answer" },
    { role: "user", content: longText },
  ]);
  assert.equal(messages.at(-1)?.content, longText);
  const retrievalQuery = buildRetrievalQuery(messages);
  assert.match(retrievalQuery, /BEGIN/);
  assert.match(retrievalQuery, /FINAL INSTRUCTION/);
});

test("licensed online lexicon participates in retrieval", async () => {
  const passages = await retrieve("Lugbara word for bark", 4);
  assert.ok(passages.some((passage) => passage.source.includes("PanLex")));
});

test("local knowledge answers common Lugbara questions directly", () => {
  const arua = fastIntentAnswer("Arua i ngoa?");
  assert.match(arua, /Arua.*Uganda.*West Nile/);

  const jesus = fastIntentAnswer("Yesu ma mvii adii");
  assert.match(jesus, /Petero.*Andrea.*Matayo.*Toma/);
  assert.doesNotMatch(jesus, /Ma afa aza isule/);

  const followUp = fastIntentAnswer("Eri ewa Kampala dria?", [
    { role: "user", content: "Arua i ngoa?" },
    { role: "assistant", content: "Arua ovu West Nile niria." },
    { role: "user", content: "Eri ewa Kampala dria?" },
  ]);
  assert.match(followUp, /kilometre 520/);
});

test("corpus fallback returns retrieved evidence instead of a repeated apology", () => {
  const answer = fallbackAnswer("E'yo azi", [
    { text: "Afa azi Lugbarati niri ovu do.", source: "test", quality: 0.98, score: 4.2 },
  ]);
  assert.match(answer, /Afa azi Lugbarati niri ovu do/);
  assert.doesNotMatch(answer, /Ma afa aza isule/);
});

test("corpus fallback answers licensed lexicon questions directly", () => {
  const answer = fallbackAnswer("Afa bark omve Lugbarati ngoni?", [
    { text: "Lugbara word or phrase: ɔ́ɓɔ́kɔ. English meaning: bark.", source: "PanLex", quality: 0.99, score: 5 },
  ]);
  assert.match(answer, /ɔ́ɓɔ́kɔ/);
  assert.doesNotMatch(answer, /Afa imbaria/);
});

test("community learning rejects sensitive or uncertain text", () => {
  assert.equal(inspectCommunityText("E'yo mini ma dri azini.").accepted, true);
  assert.equal(inspectCommunityText("My password: Secret123").accepted, false);
  assert.equal(inspectCommunityText("Call me on 0771234567 e'yo mini").accepted, false);
});
