import { NextResponse } from "next/server";
export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    agent: "Anguzu",
    language: "Lugbara (lgg)",
    chat: (
      process.env.ANGUZU_API_TOKEN
      || process.env.AI_GATEWAY_API_KEY
      || process.env.OPENROUTER_API_KEY
      || process.env.VERCEL_OIDC_TOKEN
      || process.env.SUNBIRD_API_TOKEN
      || process.env.AUTH_TOKEN
    ) ? "ready" : "offline",
    speech: (process.env.SUNBIRD_API_TOKEN || process.env.AUTH_TOKEN) ? "ready" : "offline",
  });
}
