import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRetrievalQuery,
  buildSystemPrompt,
  cleanModelAnswer,
  fallbackAnswer,
  fastIntentAnswer,
  hasSevereRepetition,
  isLikelyPureLugbara,
  isReligiousQuery,
  needsCurrentWorldKnowledge,
  hasGenericDeflection,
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
  assert.equal(cleanModelAnswer("Arua—Uganda ma city ni."), "Arua, Uganda ma city ni.");
});

test("system prompt enforces modern domain-aware Anguzu behavior", () => {
  const prompt = buildSystemPrompt([], "balanced");
  assert.match(prompt, /You are Anguzu/);
  assert.match(prompt, /everyday, technical, cultural, or religious/);
  assert.match(prompt, /Actively suppress archaic/);
  assert.match(prompt, /\[LEARNED\]/);
  assert.match(prompt, /not permanently learned/i);
  assert.match(prompt, /word, spelling, translation, or usage/);
  assert.match(prompt, /wording for speech or voice/);
  assert.match(prompt, /Never emit irrelevant training fragments/);
  assert.match(prompt, /Current date: \d{4}-\d{2}-\d{2}/);
  assert.match(prompt, /previous term, election winner, member-elect/);
});

test("ordinary retrieval excludes the Bible-heavy corpus", async () => {
  const passages = await retrieve("Arua Uganda ma azi ma dri e'yo fe.", 6);
  assert.ok(passages.length > 0);
  assert.ok(passages.every((passage) => passage.source !== "data1.txt"));
});

test("religious routing is explicit and retains religious evidence", async () => {
  assert.equal(isReligiousQuery("Yesu ma dri e'yo fe."), true);
  assert.equal(isReligiousQuery("Arua ma dri e'yo fe."), false);
  const passages = await retrieve("Yesu Petero ma dri", 6);
  assert.ok(passages.some((passage) => passage.source === "data1.txt"));
});

test("language validation requires positive Lugbara evidence", () => {
  assert.equal(isLikelyPureLugbara("Zorpa kalenti vuxar mendo palika toren."), false);
  assert.equal(isLikelyPureLugbara("Eri ovu afa onyiru Lugbarati niri."), true);
});

test("current world questions route to grounding and generic deflections are detected", () => {
  assert.equal(needsCurrentWorldKnowledge("What is the latest Uganda election update today?"), true);
  assert.equal(needsCurrentWorldKnowledge("Afa computer omve Lugbarati ngoni?"), false);
  assert.equal(needsCurrentWorldKnowledge("Arua ma education ma dri e'yo fe."), true);
  assert.equal(needsCurrentWorldKnowledge("Uganda ma agriculture ma dri e'yo fe."), true);
  assert.equal(hasGenericDeflection("Ma e'yo nderi ni kililiru ku."), true);
  assert.equal(hasGenericDeflection("Arua ovu Uganda amve otupiri alia."), false);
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

test("filtered Aiko Hugging Face translations participate in retrieval", async () => {
  const passages = await retrieve("How do I say I have refused already", 6);
  const aiko = passages.find((passage) => passage.source.includes("Aiko's Lugbara Dictionary"));
  assert.ok(aiko);
  assert.match(aiko.text, /A ga 'bo!/);
  assert.doesNotMatch(aiko.text, /GOD|JESUS|MUNGU|YESU/i);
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

test("corpus fallback does not present an unrelated passage as an answer", () => {
  const answer = fallbackAnswer("E'yo azi", [
    { text: "Afa azi Lugbarati niri ovu do.", source: "test", quality: 0.98, score: 4.2 },
  ]);
  assert.doesNotMatch(answer, /Afa azi Lugbarati niri ovu do/);
  assert.match(answer, /kililiru ku/);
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
