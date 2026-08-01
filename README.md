# ANGUZU

ANGUZU is a Lugbarati-first conversational AI application grounded in the four
local datasets. On Vercel it uses GPT-5.6 Terra for normal chat and GPT-5.6 Sol for
deep mode through AI Gateway, while keeping the current Lugbara language service as
translation, speech, and chat fallback. It includes corpus cleaning, BM25 retrieval,
conversation-aware grounding, Lugbarati-only output checks,
chat, speech recognition, and Lugbara voice synthesis.

The interface includes persistent conversation history, conversation search,
light/dark/system themes, compact mode, brief/balanced/deep response modes,
response timing, regeneration, cancellation, microphone input, and user-activated
Lugbara speech playback. Answers remain silent until the listen button is clicked.

## Run locally

```bash
npm install
npm run data:import-online
npm run data:import-hf-aiko
npm run data:prepare
copy .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. Without a language-service token ANGUZU runs in a
limited local/corpus mode, which makes the interface and grounding pipeline testable offline.
For generative chat and voice, create a token at `https://api.sunbird.ai/tokens`
and set `SUNBIRD_API_TOKEN` in `.env.local`.

## Architecture

1. `scripts/prepare-corpus.mjs` normalizes, quality-scores, deduplicates, and splits
   all four source files without changing them.
2. `/api/chat` retrieves relevant Lugbarati passages using the current message and
   recent conversation context, then sends them with ANGUZU's Lugbarati-only contract.
3. Retrieval uses quality-weighted BM25 ranking, near-duplicate suppression, source
   diversity, and a cached inverted index rather than rescanning the full corpus.
   Its search fold understands straight, curly, or missing apostrophes, omitted tone
   marks, and common Lugbara keyboard substitutions without altering displayed text.
   Common intents return locally, and identical conversations use a 30-minute
   bounded response cache.
4. Generated output is checked for provider-name leakage, English leakage, query
   echoes, incomplete tails, repeated n-grams, and duplicate list items. Failed-language
   output is translated to `lgg`; persistent failures return a safe Lugbarati answer.
5. `/api/transcribe` and `/api/speech` proxy Sunbird's Lugbara STT and `lugbara_female`
   TTS while keeping the API token on the server.

## Checks

```bash
npm run data:audit
npm run test:agent
npm run lint
npm run build
```

The health endpoint is `GET /api/health`.

## Daily community learning

The “ANGUZU imba” setting is off by default. If a person explicitly enables it,
ANGUZU anonymously queues their prompt and response. Obvious email addresses, phone
numbers, credentials, card numbers, and other sensitive-looking content are not stored.
Queued model answers are never promoted as facts. Run this command daily:

```bash
npm run learning:promote
```

On Vercel, each consented example is written to a private Blob object. The protected
`/api/cron/learn` route runs daily, promotes only deduplicated, non-repetitive, likely
Lugbarati user text, and refreshes `community-corpus.jsonl`; retrieval sees changes
within five minutes. `npm run learning:promote` remains available for local or
traditional servers. Do not perform unattended daily weight
updates: poisoning, privacy leakage, and catastrophic forgetting require review and
an evaluation gate before any new training batch is deployed.

See [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md) for the production setup.

## Sunflower adaptation

The cleaned corpus is monolingual, so the technically valid first training stage is
continued pretraining, not invented question/answer fine-tuning. A reproducible
4-bit LoRA program is in `training/continued_pretrain.py`:

```bash
python -m venv .venv
pip install -r training/requirements.txt
npm run training:prepare
python training/continued_pretrain.py
```

The preparation step keeps all eligible non-Bible sources and deterministically
caps the Bible-heavy source at 15% of the training mixture. Retrieval-only sources
with unclear training rights are excluded. Run training on a CUDA Linux machine
with sufficient VRAM after accepting the gated
Sunflower model terms. Do not deploy the adapter until Lugbara-speaking reviewers
compare it against the base model on a separately authored evaluation set.

The application can serve a deployed adapter or any stronger OpenAI-compatible model
without code changes by setting `ANGUZU_CHAT_URL`, `ANGUZU_API_TOKEN`, and
`ANGUZU_MODEL`. If that primary endpoint fails, chat falls back to the configured
Lugbara language service.

Sunbird SALT can add 25,000 parallel, locally relevant sentences and speech. It is
gated and CC BY-SA 4.0; after accepting its terms, set `HF_TOKEN` and run
`python scripts/import-salt.py`. See [the dataset card](data/DATASET_CARD.md) for
provenance, limitations, and licensing notes. Run `npm run data:prepare` again after
the import; the cleaner discovers the attributed SALT file automatically.

The CC BY 4.0 ASJP Lugbara wordlist is already included as a small retrieval-only
glossary. Rebuild it with `npm run data:import-asjp`.

## Licensed online knowledge

Run `npm run data:import-online` to refresh the online corpus. The importer currently
adds 93 Lugbara/English basic concepts from the CC0 PanLex Swadesh corpus and the
CC BY-SA Lugbara entries available in English Wiktionary. Every row records its URL,
license, source, and quality. Sources with unclear reuse rights, synthetic dictionary
content, duplicated Bible text, and unreviewed jailbreak data are excluded.

This corpus works without another API key. For optional live web grounding on weak
retrieval or Deep mode, set `ANGUZU_WEB_SEARCH=true` on Vercel. That uses AI Gateway's
web-search tool and can create per-search charges, so it is disabled by default.

The pinned Hugging Face importer adds filtered retrieval pairs from
`AikoGraphics/LugbaraDictionary`. It keeps direct Lugbara translations and
structurally valid lowercase headwords while excluding religious material,
promotional text, proper names, numbered entries, malformed rows, and duplicates.
Because the publisher declares only a generic `cc` tag rather than a specific
Creative Commons variant, the records remain attributed and retrieval-only; they
are not silently added to model-training files. Rebuild them with
`npm run data:import-hf-aiko` and inspect the generated audit report before use.
