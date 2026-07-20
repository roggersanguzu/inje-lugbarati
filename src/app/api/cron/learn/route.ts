import { promoteVercelLearning } from "@/lib/community";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: "Private Blob storage is not configured." }, { status: 503 });
  }
  try {
    return Response.json({ success: true, ...(await promoteVercelLearning()) });
  } catch (error) {
    console.error("Anguzu daily learning error", error);
    return Response.json({ error: "Daily learning failed." }, { status: 500 });
  }
}
