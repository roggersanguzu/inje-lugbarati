import { createHash } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";

const CORPUS_PATH = "anguzu-learning/community-corpus.jsonl";
const INBOX_PREFIX = "anguzu-learning/inbox/";

const englishMarkers = new Set(
  "the and is are was were be to of in on for from with this that these those what when where why who how can could would should please tell explain give make help password phone email address".split(" "),
);
const lugbaraHints = new Set(
  "eri e'yo angu afa 'ba nyaku dria mini ovu nga ma mi emi mungu ayiko onyiru ngoni azini omve dri alia andru o'du".split(" "),
);
const sensitivePatterns = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?256|0)\d{9}\b/,
  /https?:\/\//i,
  /\b(?:password|passcode|pin|secret|token)\s*[:=]/i,
  /\b(?:\d[ -]*?){13,19}\b/,
];

type CommunityRow = {
  text: string;
  source: "community-opt-in";
  quality: number;
  learnedAt: string;
};

function words(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{M}']+/gu) ?? [];
}

function fingerprint(text: string) {
  return createHash("sha256")
    .update(text.toLowerCase().replace(/[^\p{L}\p{M}0-9']+/gu, " ").trim())
    .digest("hex");
}

export function inspectCommunityText(text: string) {
  const tokens = words(text);
  const englishHits = tokens.filter((word) => englishMarkers.has(word)).length;
  const lugbaraHits = tokens.filter((word) => lugbaraHints.has(word)).length;
  const uniqueRatio = new Set(tokens).size / Math.max(1, tokens.length);
  const reasons = [
    (tokens.length < 3 || tokens.length > 120) && "length",
    sensitivePatterns.some((pattern) => pattern.test(text)) && "sensitive",
    englishHits / Math.max(1, tokens.length) > 0.08 && "mixed_english",
    !(lugbaraHits || text.includes("'")) && "language_uncertain",
    tokens.length >= 8 && uniqueRatio < 0.45 && "repetition",
  ].filter((reason): reason is string => Boolean(reason));
  return { accepted: reasons.length === 0, reasons };
}

function parseJsonl(raw: string): CommunityRow[] {
  return raw.split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try {
      const row = JSON.parse(line) as CommunityRow;
      return typeof row.text === "string" ? [row] : [];
    } catch {
      return [];
    }
  });
}

async function readPrivateBlob(pathname: string) {
  const result = await get(pathname, { access: "private" });
  if (result?.statusCode !== 200 || !result.stream) return "";
  return new Response(result.stream).text();
}

export async function loadVercelCommunityCorpus() {
  if (!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) return "";
  try {
    return await readPrivateBlob(CORPUS_PATH);
  } catch (error) {
    console.error("Anguzu community corpus read error", error);
    return "";
  }
}

async function listInbox() {
  const blobs: Array<{ pathname: string; url: string }> = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: INBOX_PREFIX, limit: 1000, cursor });
    blobs.push(...page.blobs.map(({ pathname, url }) => ({ pathname, url })));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor && blobs.length < 10_000);
  return blobs;
}

export async function promoteVercelLearning() {
  const [existingRaw, inbox] = await Promise.all([readPrivateBlob(CORPUS_PATH), listInbox()]);
  const existing = parseJsonl(existingRaw);
  const seen = new Set(existing.map((row) => fingerprint(row.text)));
  const added: CommunityRow[] = [];
  const rejected: Record<string, number> = {};
  const processedUrls: string[] = [];

  for (const blob of inbox) {
    try {
      const raw = await readPrivateBlob(blob.pathname);
      const record = JSON.parse(raw) as { consent?: unknown; input?: unknown };
      if (record.consent !== true || typeof record.input !== "string") {
        rejected.invalid = (rejected.invalid ?? 0) + 1;
        processedUrls.push(blob.url);
        continue;
      }
      const text = record.input.replace(/\s+/g, " ").trim();
      const audit = inspectCommunityText(text);
      const key = fingerprint(text);
      if (!seen.has(key) && audit.accepted) {
        seen.add(key);
        added.push({ text, source: "community-opt-in", quality: 0.9, learnedAt: new Date().toISOString() });
      } else if (!audit.accepted) {
        for (const reason of audit.reasons) rejected[reason] = (rejected[reason] ?? 0) + 1;
      }
      processedUrls.push(blob.url);
    } catch {
      rejected.invalid = (rejected.invalid ?? 0) + 1;
      processedUrls.push(blob.url);
    }
  }

  const combined = [...existing, ...added];
  if (inbox.length) {
    await put(CORPUS_PATH, combined.length ? `${combined.map((row) => JSON.stringify(row)).join("\n")}\n` : "", {
      access: "private",
      allowOverwrite: true,
      contentType: "application/x-ndjson",
      cacheControlMaxAge: 60,
    });
    if (processedUrls.length) await del(processedUrls);
  }

  const report = { queued: inbox.length, existing: existing.length, promoted: added.length, rejected };
  await put(`anguzu-learning/reports/${new Date().toISOString().replace(/[:.]/g, "-")}.json`, JSON.stringify(report), {
    access: "private",
    addRandomSuffix: true,
    contentType: "application/json",
  });
  return report;
}
