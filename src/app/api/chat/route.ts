import { after, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import {
  buildSystemPrompt,
  buildRetrievalQuery,
  cleanModelAnswer,
  fastIntentAnswer,
  groundedLexiconAnswer,
  hasSevereRepetition,
  fallbackAnswer,
  isLikelyPureLugbara,
  hasGenericDeflection,
  MAX_USER_MESSAGE_CHARS,
  needsCurrentWorldKnowledge,
  removeQueryEcho,
  retrieve,
  ResponseStyle,
  sanitizeMessages,
} from "@/lib/anguzu";
import { queueLearningExample } from "@/lib/learning";

export const runtime = "nodejs";
export const maxDuration = 60;

const SUNBIRD_CHAT_URL = "https://api.sunbird.ai/tasks/chat/completions";
const SUNBIRD_TRANSLATE_URL = "https://api.sunbird.ai/tasks/translate";
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const VERCEL_AI_GATEWAY_CHAT_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";
const VERCEL_AI_GATEWAY_RESPONSES_URL = "https://ai-gateway.vercel.sh/v1/responses";
const responseCache = new Map<string, { expires: number; value: Record<string, unknown> }>();
let gatewayWebDisabledUntil = 0;
let openRouterWebDisabledUntil = 0;

type ProviderResponse = Record<string, unknown>;

class ProviderRequestError extends Error {
  constructor(public readonly status?: number, public readonly timedOut = false) {
    super(timedOut ? "Language service timed out" : `Language service failed${status ? ` (${status})` : ""}`);
    this.name = "ProviderRequestError";
  }
}

async function providerRequest(url: string, token: string, body: object, timeoutMs: number) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name);
    throw new ProviderRequestError(undefined, timedOut);
  }
  if (!response.ok) {
    // Do not leak upstream model names or response bodies into logs or the UI.
    await response.body?.cancel().catch(() => undefined);
    throw new ProviderRequestError(response.status);
  }
  return response.json() as Promise<ProviderResponse>;
}

function reportProviderFailure(path: string, error: unknown) {
  const failure = error instanceof ProviderRequestError
    ? { status: error.status, timedOut: error.timedOut }
    : { status: undefined, timedOut: false };
  console.warn(`Anguzu ${path} unavailable; continuing safely`, failure);
}

async function chatRequest(
  body: Record<string, unknown>,
  style: ResponseStyle,
  safetyIdentifier?: string,
  enableWebSearch = false,
): Promise<ProviderResponse | null> {
  const gatewayToken = process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN;
  const openRouterToken = process.env.OPENROUTER_API_KEY;
  // A language-specialized model cannot know live events. Ground current/world
  // questions first, then validate/translate the grounded result below.
  if (enableWebSearch && gatewayToken && Date.now() >= gatewayWebDisabledUntil) {
    try {
      const response = await providerRequest(VERCEL_AI_GATEWAY_RESPONSES_URL, gatewayToken, {
        model: "openai/gpt-5.6-sol",
        input: body.messages,
        tools: [{ type: "web_search" }],
        reasoning: { effort: style === "deep" ? "medium" : "low" },
        max_output_tokens: style === "brief" ? 700 : style === "deep" ? 2200 : 1200,
        ...(safetyIdentifier ? { safety_identifier: safetyIdentifier } : {}),
      }, style === "deep" ? 35_000 : 22_000);
      return { ...response, anguzuWebSearchUsed: true };
    } catch (error) {
      reportProviderFailure("grounded web reasoning path", error);
      if (error instanceof ProviderRequestError && [401, 402, 403].includes(error.status ?? 0)) {
        gatewayWebDisabledUntil = Date.now() + 60 * 60_000;
      }
    }
  }

  if (enableWebSearch && openRouterToken && Date.now() >= openRouterWebDisabledUntil) {
    try {
      const response = await providerRequest(OPENROUTER_CHAT_URL, openRouterToken, {
        ...body,
        model: process.env.OPENROUTER_MODEL || "~google/gemini-flash-latest",
        plugins: [{ id: "web", engine: "exa", max_results: 5 }],
        reasoning: { effort: style === "deep" ? "low" : "minimal", exclude: true },
        max_tokens: style === "brief" ? 500 : style === "deep" ? 1_400 : 900,
      }, style === "deep" ? 35_000 : 22_000);
      return { ...response, anguzuWebSearchUsed: true };
    } catch (error) {
      reportProviderFailure("OpenRouter grounded web path", error);
      if (error instanceof ProviderRequestError && [401, 402, 403].includes(error.status ?? 0)) {
        openRouterWebDisabledUntil = Date.now() + 60 * 60_000;
      }
    }
  }

  // Prefer the provider trained specifically for Lugbara. Generic multilingual
  // models can reason well but often produce fluent-looking invented Lugbara.
  const lugbaraToken = process.env.SUNBIRD_API_TOKEN ?? process.env.AUTH_TOKEN;
  if (lugbaraToken) {
    try {
      return await providerRequest(
        SUNBIRD_CHAT_URL,
        lugbaraToken,
        { ...body, model: "sunflower-14b" },
        style === "deep" ? 18_000 : style === "brief" ? 8_000 : 12_000,
      );
    } catch (error) {
      reportProviderFailure("Lugbara generation path", error);
    }
  }

  if (openRouterToken) {
    try {
      return await providerRequest(OPENROUTER_CHAT_URL, openRouterToken, {
        ...body,
        model: process.env.OPENROUTER_MODEL || "~google/gemini-flash-latest",
        frequency_penalty: 0.35,
        presence_penalty: 0.1,
        repetition_penalty: 1.08,
        // Current "latest" aliases may resolve to thinking models. Minimal
        // reasoning preserves the output budget for the visible Lugbara reply.
        reasoning: { effort: style === "deep" ? "low" : "minimal", exclude: true },
        max_tokens: style === "brief" ? 300 : style === "deep" ? 1_000 : 600,
      }, style === "deep" ? 30_000 : style === "brief" ? 10_000 : 16_000);
    } catch (error) {
      reportProviderFailure("OpenRouter reasoning path", error);
    }
  }

  const customUrl = process.env.ANGUZU_CHAT_URL;
  const customToken = process.env.ANGUZU_API_TOKEN;
  let advancedPathAttempted = false;
  if (customUrl && customToken) {
    advancedPathAttempted = true;
    try {
      return await providerRequest(customUrl, customToken, {
        ...body,
        model: process.env.ANGUZU_MODEL || body.model,
      }, style === "deep" ? 25_000 : style === "brief" ? 8_000 : 12_000);
    } catch (error) {
      reportProviderFailure("primary reasoning path", error);
    }
  }

  if (gatewayToken) {
    advancedPathAttempted = true;
    try {
      const { temperature: _temperature, top_p: _topP, max_tokens: _maxTokens, ...gatewayBody } = body;
      void _temperature;
      void _topP;
      void _maxTokens;
      return await providerRequest(VERCEL_AI_GATEWAY_CHAT_URL, gatewayToken, {
        ...gatewayBody,
        model: style === "deep" ? "openai/gpt-5.6-sol" : "openai/gpt-5.6-terra",
        reasoning_effort: style === "deep" ? "medium" : "low",
        max_completion_tokens: style === "brief" ? 500 : style === "deep" ? 2000 : 1000,
        ...(safetyIdentifier ? { safety_identifier: safetyIdentifier } : {}),
      }, style === "deep" ? 25_000 : style === "brief" ? 8_000 : 12_000);
    } catch (error) {
      reportProviderFailure("reasoning path", error);
    }
  }
  // Once an advanced path was attempted, return to the local corpus instead of
  // stacking another remote wait onto an already slow request.
  if (advancedPathAttempted) return null;
  return null;
}

function responseText(completion: ProviderResponse | null) {
  const choices = completion?.choices as Array<{ message?: { content?: string } }> | undefined;
  const chatText = choices?.[0]?.message?.content;
  if (typeof chatText === "string") return chatText;
  if (typeof completion?.output_text === "string") return completion.output_text;
  const output = completion?.output as Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }> | undefined;
  return (output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((item) => item.type === "output_text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
}

function rememberIfAllowed(allowed: boolean, input: string, response: string) {
  if (!allowed) return;
  after(async () => {
    await queueLearningExample({ input, response }).catch(() => console.warn("Anguzu learning queue unavailable"));
  });
}

export async function POST(request: Request) {
  try {
    const startedAt = performance.now();
    const body = (await request.json()) as {
      messages?: unknown;
      options?: { style?: unknown; learnFromMe?: unknown; safetyIdentifier?: unknown };
    };
    if (
      Array.isArray(body.messages)
      && body.messages.some((message) => Boolean(message)
        && typeof message === "object"
        && (message as { role?: unknown }).role === "user"
        && typeof (message as { content?: unknown }).content === "string"
        && ((message as { content: string }).content.length > MAX_USER_MESSAGE_CHARS))
    ) {
      return NextResponse.json(
        { error: `Text is too long. Send at most ${MAX_USER_MESSAGE_CHARS.toLocaleString("en-US")} characters at once so Anguzu can read it completely.` },
        { status: 413 },
      );
    }
    const messages = sanitizeMessages(body.messages);
    const latest = [...messages].reverse().find((message) => message.role === "user");
    if (!latest) return NextResponse.json({ error: "E'yo ozi ku." }, { status: 400 });

    const style: ResponseStyle = ["brief", "balanced", "deep"].includes(String(body.options?.style))
      ? (body.options?.style as ResponseStyle)
      : "balanced";
    const learnFromMe = body.options?.learnFromMe === true;
    const currentWorldQuestion = needsCurrentWorldKnowledge(latest.content);
    const safetyIdentifier = typeof body.options?.safetyIdentifier === "string" && body.options.safetyIdentifier
      ? createHash("sha256").update(body.options.safetyIdentifier.slice(0, 128)).digest("hex")
      : undefined;
    const fastAnswer = fastIntentAnswer(latest.content, messages);
    if (fastAnswer) {
      rememberIfAllowed(learnFromMe, latest.content, fastAnswer);
      return NextResponse.json({ message: fastAnswer, mode: "local", sources: [], cached: false, timing: { totalMs: Math.round(performance.now() - startedAt) } });
    }

    const cacheHash = createHash("sha256").update(style);
    for (const { role, content } of messages) cacheHash.update(`\u0000${role}\u0000${content}`);
    const cacheKey = cacheHash.digest("hex");
    const cached = currentWorldQuestion ? undefined : responseCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      rememberIfAllowed(learnFromMe, latest.content, String(cached.value.message ?? ""));
      return NextResponse.json({ ...cached.value, cached: true, timing: { retrievalMs: 0, totalMs: Math.round(performance.now() - startedAt) } });
    }

    const retrievalStartedAt = performance.now();
    const retrievalQuery = buildRetrievalQuery(messages);
    const passages = await retrieve(retrievalQuery, style === "deep" ? 4 : 3);
    const retrievalMs = Math.round(performance.now() - retrievalStartedAt);
    const lexiconAnswer = groundedLexiconAnswer(latest.content, passages);
    if (lexiconAnswer) {
      rememberIfAllowed(learnFromMe, latest.content, lexiconAnswer);
      return NextResponse.json({
        message: lexiconAnswer,
        mode: "corpus",
        sources: passages.map(({ source, score }) => ({ source, score })),
        cached: false,
        timing: { retrievalMs, totalMs: Math.round(performance.now() - startedAt) },
      });
    }
    const translationToken = process.env.SUNBIRD_API_TOKEN ?? process.env.AUTH_TOKEN;
    const hasChatProvider = Boolean(
      (process.env.ANGUZU_CHAT_URL && process.env.ANGUZU_API_TOKEN)
      || process.env.OPENROUTER_API_KEY
      || process.env.AI_GATEWAY_API_KEY
      || process.env.VERCEL_OIDC_TOKEN
      || translationToken,
    );
    if (!hasChatProvider) {
      const answer = fallbackAnswer(latest.content, passages);
      rememberIfAllowed(learnFromMe, latest.content, answer);
      return NextResponse.json({
        message: answer,
        mode: "corpus",
        sources: passages.map(({ source, score }) => ({ source, score })),
        cached: false,
        timing: { retrievalMs, totalMs: Math.round(performance.now() - startedAt) },
      });
    }

    const providerStartedAt = performance.now();
    const requestMessages = [{ role: "system", content: buildSystemPrompt(passages, style) }, ...messages];
    // Live web grounding is explicitly opt-in because providers charge per
    // search. It is only used when local evidence is weak or deep mode asks for
    // broader research; normal questions stay fast and corpus-first.
    const liveWebEnabled = process.env.ANGUZU_LIVE_WEB === "true";
    const enableWebSearch = (currentWorldQuestion && liveWebEnabled) || (process.env.ANGUZU_WEB_SEARCH === "true"
      && (style === "deep" || !passages.length || (passages[0]?.score ?? 0) < 1.2));
    const completion = await chatRequest({
      model: "sunflower-14b",
      messages: requestMessages,
      temperature: style === "deep" ? 0.28 : 0.18,
      top_p: 0.82,
      max_tokens: style === "brief" ? 100 : style === "deep" ? 280 : 180,
    }, style, safetyIdentifier, enableWebSearch);
    const rawAnswer = responseText(completion);
    let answer = removeQueryEcho(cleanModelAnswer(rawAnswer), latest.content);
    let usedCorpusFallback = !answer;

    // Give a capable provider one focused correction pass before discarding an
    // otherwise useful answer. This fixes mixed-English and looping output at
    // the source instead of showing the same generic corpus fallback repeatedly.
    if (answer && (!isLikelyPureLugbara(answer) || hasSevereRepetition(answer) || hasGenericDeflection(answer))) {
      const repair = await chatRequest({
        model: "sunflower-14b",
        messages: [
          ...requestMessages,
          { role: "assistant", content: answer },
          {
            role: "user",
            content: "Rewrite the previous answer once in clear, natural Lugbara only. Answer the exact task in the first sentence. Preserve concrete names, dates, numbers, and facts. Remove vague advice, generic filler, and repetition. Do not explain the rewrite.",
          },
        ],
        temperature: 0.12,
        top_p: 0.75,
        max_tokens: style === "brief" ? 120 : style === "deep" ? 320 : 220,
      }, style, safetyIdentifier, false);
      const repairedAnswer = removeQueryEcho(cleanModelAnswer(responseText(repair)), latest.content);
      if (repairedAnswer && isLikelyPureLugbara(repairedAnswer) && !hasSevereRepetition(repairedAnswer)) {
        answer = repairedAnswer;
      }
    }

    if (answer && !isLikelyPureLugbara(answer) && translationToken) {
      try {
        const translated = await providerRequest(SUNBIRD_TRANSLATE_URL, translationToken, {
          target_language: "lgg",
          text: answer,
        }, 4_000);
        const output = translated.output as { translated_text?: string } | undefined;
        answer = removeQueryEcho(cleanModelAnswer(output?.translated_text ?? ""), latest.content);
      } catch (error) {
        reportProviderFailure("translation path", error);
        answer = "";
        usedCorpusFallback = true;
      }
    }

    answer = cleanModelAnswer(answer);
    if (!answer || !isLikelyPureLugbara(answer) || hasSevereRepetition(answer)) {
      answer = fallbackAnswer(latest.content, passages);
      usedCorpusFallback = true;
    }

    const value = {
      message: answer,
      mode: usedCorpusFallback ? "corpus" : completion?.anguzuWebSearchUsed ? "anguzu-web" : "anguzu",
      sources: passages.map(({ source, score }) => ({ source, score })),
      cached: false,
      timing: {
        retrievalMs,
        providerMs: Math.round(performance.now() - providerStartedAt),
        totalMs: Math.round(performance.now() - startedAt),
      },
    };
    if (!currentWorldQuestion) {
      responseCache.set(cacheKey, { expires: Date.now() + 30 * 60_000, value });
      if (responseCache.size > 100) responseCache.delete(responseCache.keys().next().value!);
    }
    rememberIfAllowed(learnFromMe, latest.content, answer);
    return NextResponse.json(value);
  } catch (error) {
    const failure = error instanceof Error ? { name: error.name } : { name: "UnknownError" };
    console.error("Anguzu recovered from an internal chat error", failure);
    return NextResponse.json({
      message: fallbackAnswer("", []),
      mode: "corpus",
      sources: [],
      cached: false,
      degraded: true,
    });
  }
}
