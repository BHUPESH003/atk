# scrub.pii

## Problem
Logs, tickets and documents put personal data into model context. Evidence is the scrubbing gap in `docs/REPORT.md`
(rank 1, `scrub`) and `docs/research/security_and_other.md` (secondary sources; no primary agent-failure issue for PII specifically).

## Engine and licence
Microsoft Presidio (`presidio-analyzer`, `presidio-anonymizer`), MIT, via a fixed `python3 -c` program
(`src/lib/scrub-pii-py.mjs`). Needs a spaCy model (`python -m spacy download en_core_web_lg`). Nothing is downloaded by the tool.

## Usage
```
atk scrub pii --text "Mail jane@example.com" --mode redact
atk scrub pii --path notes.txt --entities PERSON,EMAIL_ADDRESS --min_score 0.6
```
Shape: `data:{engine, mode, total_spans, spans:[{entity,start,end,score,preview}], redacted_text?}`. Offsets are code points.
Scan mode returns masked previews only (2 chars + length; under 8 chars just the length); redact mode returns
`redacted_text` with `<ENTITY_TYPE>` replacements. Inputs: `text` or `path`, `mode`, `entities` (default
PERSON, EMAIL_ADDRESS, PHONE_NUMBER, CREDIT_CARD, IBAN_CODE, IP_ADDRESS, US_SSN), `language` (en), `min_score` (0.5),
`max_results` (200), `max_chars` (20000).

## Limits and safety
- User text reaches python only as JSON on stdin; the script source is a constant. Entity names and language are
  validated against strict patterns. Python runs in an empty temp cwd.
- Caps: 1,000,000 chars input, 120 s timeout, bounded output. No network.
- Missing python packages or spaCy model return `missing_dependency` with the install hint.
- **Presidio is a heuristic detector, not a guarantee.** Expect false positives (e.g. product or place names as PERSON,
  digit strings as PHONE_NUMBER) and false negatives (unusual names, non-English text with the `en` model, obfuscated or
  split values, context-dependent identifiers). Tune `min_score`; review before sharing. Default language is English only.

## Verified vs unverified
- Verified: input validation, missing-python and missing-package paths, result shaping, masking, truncation against
  **canned python output** (`test/scrub.test.mjs`).
- **Unverified: everything involving real Presidio/spaCy** (not installed). The python script's API calls
  (`AnalyzerEngine.analyze`, `AnonymizerEngine.anonymize`, default `replace` operator giving `<ENTITY_TYPE>`) are written
  from documentation and never executed.

## Measured
Not measured: Presidio is not installed, so no accuracy or token figures exist.
