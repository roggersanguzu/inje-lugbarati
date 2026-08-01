import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const token = process.env.SUNBIRD_API_TOKEN ?? process.env.AUTH_TOKEN;
  if (!token) return NextResponse.json({ error: "O'duko aza edele ku." }, { status: 503 });

  const incoming = await request.formData();
  const audio = incoming.get("audio");
  if (!(audio instanceof File) || !audio.size) return NextResponse.json({ error: "O'duko isuni ku." }, { status: 400 });
  if (audio.size > 25 * 1024 * 1024) return NextResponse.json({ error: "O'duko eri amboru ndeni." }, { status: 413 });

  const outgoing = new FormData();
  outgoing.set("audio", audio, audio.name || "anguzu-recording.webm");
  outgoing.set("language", "lgg");
  outgoing.set("platform", "modal");

  try {
    const response = await fetch("https://api.sunbird.ai/tasks/audio/transcriptions", {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      body: outgoing,
      signal: AbortSignal.timeout(45_000),
    });
    const result = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      return NextResponse.json({ error: "O'duko eriza eri saa 'diri ku." }, { status: 503 });
    }
    const transcription = typeof result.audio_transcription === "string"
      ? result.audio_transcription
      : typeof result.text === "string" ? result.text : "";
    if (!transcription.trim()) return NextResponse.json({ error: "E'yo o'dukoa isuni ku." }, { status: 503 });
    return NextResponse.json({ audio_transcription: transcription.trim(), language: "lgg" });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "O'duko eriza sawa ni adra. Ozi azini."
      : "O'duko eriza eri onzi.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
