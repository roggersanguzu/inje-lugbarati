import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const token = process.env.SUNBIRD_API_TOKEN ?? process.env.AUTH_TOKEN;
  if (!token) return NextResponse.json({ error: "O'duko aza edele ku." }, { status: 503 });

  const { text } = (await request.json()) as { text?: string };
  if (!text?.trim()) return NextResponse.json({ error: "E'yo o'duko edezuri isuni ku." }, { status: 400 });

  try {
    const response = await fetch("https://api.sunbird.ai/tasks/audio/speech", {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.trim().slice(0, 1600), model: "spark-tts", voice: "lugbara_female", response_mode: "url" }),
      signal: AbortSignal.timeout(12_000),
    });
    const result = await response.json().catch(() => ({})) as {
      audio_url?: string;
      url?: string;
      output?: { audio_url?: string; url?: string };
      detail?: string;
      error?: string;
    };
    if (!response.ok) {
      return NextResponse.json({ error: "O'duko aza eri saa 'diri ku." }, { status: 503 });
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
