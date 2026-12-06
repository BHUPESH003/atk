# doc.docx (B7)

## Problem
python-docx does not model tracked changes ([python-docx #566](https://github.com/python-openxml/python-docx/issues/566))
and Claude Code users asked for track-changes editing ([#9631](https://github.com/anthropics/claude-code/issues/9631),
31 reactions); see `docs/REPORT.md`. `doc.docx` reads a document, lists tracked changes, and writes a tracked find/replace
to a NEW file.

## Engine and licence
None external: pure Node (`src/lib/office-zip.mjs` zip reader/writer on `node:zlib`, `src/lib/office-docx.mjs` string
edits on `word/document.xml`). No dependencies, no subprocess. LibreOffice (GPL, subprocess) was used only to check output
in tests.

## Usage
```
atk doc docx --path in.docx                                  # op=read
atk doc docx --path in.docx --op changes
atk doc docx --path in.docx --op replace --find "quick brown fox" --replace_with "slow red cat" --output out.docx
```
Real output of the replace (input made by LibreOffice from HTML, `quick `, `brown` (bold), ` fox` were three runs):
```
{"replacements":1,"matches_found":1,"paragraphs_changed":1,"tracked":true,"author":"atk","output":".../o.docx"}
```
then `changes` lists three deletions (`quick `, `brown`, ` fox`) and one insertion (`slow red cat`), all author `atk`.

- `read`: `paragraphs: [{index, text, style?}]`, `paragraph_count`, `has_tracked_changes`,
  `changes: {insertions, deletions, other}`. DECISION: text is the document as it reads with all changes accepted (pending
  insertions included, deletions excluded). Empty paragraphs are omitted (indexes kept). Body only: no headers, footers,
  footnotes. `style` is the style id. `max_chars` (default 20000) truncates with `hint: retry with start=N`.
- `changes`: `{type, paragraph, author, date, id, text}`, `limit` default 100 (max 1000), `start` paragraph filter.
- `replace`: `find` (literal, case-sensitive, within ONE paragraph, no newline), `replace_with` (may be empty), `output`
  (REQUIRED, must not exist, never the input), `author` (default atk), `tracked` (default true), `max_replacements`
  (1-100, default 1), optional `date`. Tracked mode wraps each affected run piece in `w:del` (keeping that run's `w:rPr`)
  and adds one `w:ins` after the last deletion with the first affected run's `w:rPr`. Untracked mode just swaps the text.
  No match: `ok` with `replacements: 0` and a warning, nothing written.

## Limits and safety
- Only `word/document.xml` is rewritten; every other part is copied with its original compressed bytes. Entry order is
  kept except `[Content_Types].xml`, which is moved first. Local-header flags are normalised (no data descriptors).
- Targeted string edits, not a parse/serialise round trip. After editing, the tool re-extracts the paragraph text and
  fails (`tool_failed`, nothing written) if it differs from the expected result.
- REFUSED with `unsupported` (nothing written): a matching paragraph that already has tracked changes (ins/del/move/
  property changes), a hyperlink, field, content control, smart tag, equation or text box, or a match overlapping a run that
  holds non-text content (drawing, footnote reference...). Accept/reject those changes first. Matches that span two
  paragraphs are not found. Matches in tables are found (they are paragraphs); headers/footers/footnotes are not searched.
- Zip: caps of 5000 entries, 200 MB declared uncompressed, 50 MB for document.xml, 100 MB file; zip-slip names, zip64 and
  encrypted entries rejected; CRC/size checked on every inflate. Legacy `.doc` returns `unsupported`.
- Change ids are max existing `w:id` + 1. The date defaults to the current time (written into the file only).

## Verified vs unverified
VALIDATED WITH LIBREOFFICE, NOT WITH MICROSOFT WORD. Real-backend checks (in `test/doc-docx.test.mjs` unless noted):
(a) re-read with own `read`/`changes`: new text visible, deletions/insertions listed; (b) the output of a LibreOffice-made
docx opened in LibreOffice and converted to txt (test) and pdf (by hand): expected text present, tracked changes rendered;
(c) `unzip -t` passes, `diff -r` of extracted input vs output (by hand) differs only in `word/document.xml`, and a
synthetic test compares the compressed bytes of other parts; (d) a find spanning plain, bold and italic runs works, the bold
run's `w:rPr` is kept on its deletion, untouched runs and paragraphs are byte-identical.
Canned XML only (hand-built docx): tracked-change refusal, hyperlink and drawing-run refusal, tabs, empty replacement,
zip-slip and CRC rejection. Not verified: Word itself, Pages, Google Docs; documents with mc:AlternateContent text boxes,
`w:rsid`-heavy Word files, right-to-left text, comments and bookmarks spanning the match, `w:moveFrom` content (stripped
from reads but never exercised against a real file).

## Measured
Not measured. There is no shell one-liner for a tracked replace (the alternative is unzip plus hand-editing XML), so no
token or accuracy baseline was run. The checks above are correctness checks only.
