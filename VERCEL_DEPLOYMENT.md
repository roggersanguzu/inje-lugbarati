# Deploy Anguzu on Vercel

Anguzu is production-configured for Vercel. Normal chat uses GPT-5.6 Terra through
Vercel AI Gateway; deep mode uses GPT-5.6 Sol. Vercel supplies an OIDC token to the
deployed functions automatically, so no OpenAI key is stored in the application.
If the reasoning model is temporarily unavailable, chat falls back to the configured
Lugbara language service.

## One-time Vercel setup

1. Import this repository into Vercel as a Next.js project.
2. Optional: open **Storage**, create a **private Blob store**, and connect it to
   Production and Preview. This is only needed for durable community learning;
   chat, retrieval, and voice do not require Blob.
3. Open **AI Gateway** and enable usage/billing for the project. Deployed requests
   authenticate with Vercel OIDC automatically.
4. Add these Production and Preview environment variables:
   - `SUNBIRD_API_TOKEN`: current Lugbara translation, STT, TTS, and chat fallback.
   - `CRON_SECRET`: a random value of at least 16 characters.
   - Optional `ANGUZU_WEB_SEARCH=true`: live web grounding through AI Gateway. It
     can incur per-search charges and is therefore off by default.
5. Deploy. `vercel.json` registers `/api/cron/learn` at 02:00 UTC every day.

Do not manually create `VERCEL_OIDC_TOKEN`. Vercel generates it. A connected Blob
store may provide `BLOB_READ_WRITE_TOKEN`; the current Blob SDK can also use Vercel
OIDC on supported deployments.

## Production checks

1. Open `/api/health`; `chat` and `speech` should both report `ready`.
2. Ask one multi-turn question and a follow-up that uses “it” or “that”.
3. Record a short Lugbara prompt; stopping the recording should transcribe and send it.
4. Play an answer and confirm that audio is returned.
5. Enable **Anguzu imba** in Settings, send a harmless Lugbara prompt, then check the
   private Blob store for `anguzu-learning/inbox/`.
6. After the daily cron runs, check `anguzu-learning/reports/` and
   `anguzu-learning/community-corpus.jsonl`.

## Required operational controls

- Set an AI Gateway monthly budget and alerts before sharing the public URL.
- Keep the Blob store private.
- Rotate `SUNBIRD_API_TOKEN` and `CRON_SECRET` if either is exposed.
- Review daily learning reports and periodically have native Lugbara speakers audit
  promoted examples. The automatic job promotes user language patterns, not model
  answers or unverified facts.
