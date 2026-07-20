import { createHash } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";

type LearningExample = {
  input: string;
  response: string;
};

const SENSITIVE_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?256|0)\d{9}\b/,
  /\b(?:password|passcode|pin|secret|token)\s*[:=]/i,
  /\b(?:\d[ -]*?){13,19}\b/,
];

function clean(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000);
}

function isSensitive(value: string) {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * Queues an anonymous, explicitly opted-in example. It is not immediately added
 * to retrieval or training: the daily promotion job filters and deduplicates it.
 */
export async function queueLearningExample(example: LearningExample) {
  const input = clean(example.input);
  const response = clean(example.response);
  if (!input || !response || isSensitive(input) || isSensitive(response)) return false;

  const record = {
    id: createHash("sha256").update(`${input}\n${response}`).digest("hex").slice(0, 24),
    createdAt: new Date().toISOString(),
    language: "lgg",
    consent: true,
    input,
    response,
  };

  const webhook = process.env.ANGUZU_LEARNING_WEBHOOK_URL;
  if (webhook) {
    const result = await fetch(webhook, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.ANGUZU_LEARNING_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${process.env.ANGUZU_LEARNING_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify(record),
      signal: AbortSignal.timeout(10_000),
    });
    if (!result.ok) throw new Error(`Learning webhook returned ${result.status}`);
    return true;
  }

  if (process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN) {
    const day = record.createdAt.slice(0, 10);
    await put(`anguzu-learning/inbox/${day}/${record.id}.json`, JSON.stringify(record), {
      access: "private",
      addRandomSuffix: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    return true;
  }

  const learningPath = process.env.ANGUZU_LEARNING_PATH
    ? path.resolve(process.env.ANGUZU_LEARNING_PATH)
    : path.join(process.cwd(), "data", "community", "inbox.jsonl");
  await mkdir(path.dirname(learningPath), { recursive: true });
  await appendFile(learningPath, `${JSON.stringify(record)}\n`, "utf8");
  return true;
}
