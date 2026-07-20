# Anguzu Lugbarati corpus

## Sources

The local corpus is built from the four user-provided files in `src/`.

| Source | Observed character | Treatment |
| --- | --- | --- |
| `data1.txt` | Long, predominantly biblical prose | Chunked; retained with a domain-bias warning |
| `data2.txt` | Short news/web-like lines; some encoding corruption | Normalized, corruption checked, deduplicated |
| `data3.txt` | Words, phrases, songs, and English annotations | Short/mixed fragments rejected where detected |
| `data4.txt` | Dictionary-like words and short phrases | Short fragments rejected; usable phrases retained |

The original files are never modified. `npm run data:prepare` creates deterministic
artifacts under `data/processed/`, including accepted, rejected, training, and fixed
evaluation records. The split is based on a SHA-1 bucket of normalized text, so it
does not drift between runs.

## Appropriate uses

- Retrieval grounding for Lugbarati responses.
- Continued pretraining of an existing multilingual model.
- Corpus vocabulary and spelling analysis.

This monolingual corpus is **not** a conversational instruction dataset. A native
speaker-reviewed question/answer and preference corpus is still required before
claiming a production-quality supervised chat fine-tune.

## External data

Sunbird SALT is recommended because it contains 25,000 parallel sentences across
locally relevant domains and includes Lugbara text and speech. It is gated and
licensed CC BY-SA 4.0, so the project provides `scripts/import-salt.py` but does not
redistribute it. Accept the dataset terms and preserve attribution/share-alike
requirements before importing it.

The ASJP Lugbara basic wordlist, compiled by Viveka Velupillai, is included under
CC BY 4.0 and imported as a small retrieval-only bilingual glossary. It is not mixed
into continued-pretraining data because ASJP phonetic transcription and the current
Lugbarati orthography are not identical. Source: https://asjp.clld.org/languages/LUGBARA

The Lugbarati Language Board publishes the approved 2014 orthography and several
local stories at https://www.lugbarati.org/en/downloads. They are useful review
references, but their page does not grant a machine-learning redistribution license,
so their full text is not copied into this repository without written permission.

## Known risks

- Religious-domain overrepresentation in `data1`.
- Residual OCR, encoding, spelling, and dialect variation.
- Automated language purity checks are heuristics, not native-speaker judgments.
- The evaluation split measures held-out text loss, not conversational usefulness.
