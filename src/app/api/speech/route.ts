import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

async function requestSpeech(url: string, token: string, body: Record<string, unknown>) {
  return fetch(url, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(18_000),
  });
}

export async function POST(request: Request) {
  const token = process.env.SUNBIRD_API_TOKEN ?? process.env.AUTH_TOKEN;
  const customUrl = process.env.ANGUZU_TTS_URL;
  const customToken = process.env.ANGUZU_TTS_TOKEN;

  const { text } = (await request.json()) as { text?: string };
  if (!text?.trim()) return NextResponse.json({ error: "E'yo o'duko edezuri isuni ku." }, { status: 400 });

  // Sunbird's live catalog currently omits its documented Lugbara speaker.
  // Avoid a slow guaranteed 400; the client immediately selects an installed
  // African-region system voice unless a working custom provider is configured.
  if (!(customUrl && customToken) && process.env.ANGUZU_ENABLE_SUNBIRD_TTS !== "true") {
    return new Response(null, {
      status: 204,
      headers: { "X-Anguzu-Speech-Fallback": "browser" },
    });
  }
  if (!token && !(customUrl && customToken)) {
    return NextResponse.json({ error: "O'duko aza edele ku." }, { status: 503 });
  }

  try {
    const speechText = text.trim().slice(0, 1600);
    const response = customUrl && customToken
      ? await requestSpeech(customUrl, customToken, {
          text: speechText,
          language: "lgg",
          voice: process.env.ANGUZU_TTS_VOICE || "lugbara_female",
          response_mode: "url",
        })
      : await requestSpeech("https://api.sunbird.ai/tasks/audio/speech", token!, {
          text: speechText,
          model: "spark-tts",
          platform: "modal",
          voice: "lugbara_female",
          response_mode: "url",
        });
    const result = await response.json().catch(() => ({})) as {
      audio_url?: string;
      url?: string;
      output?: { audio_url?: string; url?: string };
      detail?: string;
      error?: string;
    };
    if (!response.ok) {
      const unavailableVoice = response.status === 400;
      return NextResponse.json({
        error: unavailableVoice
          ? "O'duko Lugbarati aza eri saa 'diri ku. Voice provider ni eri ku."
          : "O'duko aza eri saa 'diri ku.",
        code: unavailableVoice ? "LUGBARA_VOICE_UNAVAILABLE" : "TTS_UPSTREAM_ERROR",
      }, { status: 503 });
    }
    const audioUrl = result.audio_url || result.url || result.output?.audio_url || result.output?.url;
    if (!audioUrl) return NextResponse.json({ error: "O'duko aza eri saa 'diri ku." }, { status: 503 });

    const audioResponse = await fetch(audioUrl, { signal: AbortSignal.timeout(8_000) });
    if (!audioResponse.ok || !audioResponse.body) {
      return NextResponse.json({ error: "O'duko lazu eri saa 'diri ku." }, { status: 503 });
    }
    return new Response(audioResponse.body, {
      status: 200,
      headers: {
        "Content-Type": audioResponse.headers.get("content-type") || "audio/wav",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "O'duko edeza sawa ni adra. Ozi azini."
      : "O'duko edeza eri onzi.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
