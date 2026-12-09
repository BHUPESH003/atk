// One source of routing guidance: sent as MCP `instructions` (clients put it in the model's context)
// and written to CLAUDE.md / AGENTS.md by `atk init`.
export const GUIDANCE = `atk gives you bounded, verified tools for jobs where reading raw files or guessing goes wrong.
Prefer atk over native Read/shell when the task matches (find the exact tool with atk_search, run it with atk_run; CLI: atk <domain> <tool> --key value):
- PDF: doc.probe first (pages, scanned or text), then doc.text / doc.grep / doc.tables with page ranges; doc.ocr only if scanned. Never read a whole large PDF.
- Big CSV/TSV/JSONL/Parquet/Excel: data.profile, then data.query (SQL, row-capped); doc.xlsx for sheets, formulas, merged cells.
- Before pasting logs, configs or files into context or a message: scrub.secrets (and scrub.pii for personal data).
- Huge command/test/log output: exact.logsum. Unknown archive: archive.ls before archive.extract (blocks path traversal, zip bombs).
- Images over ~1500 px or ~4 MB: img.fit first. Video/audio: media.probe, media.frames, media.trim.
- Timezone/DST maths: exact.time. Exact character/byte/word counts: exact.measure. Web page as clean Markdown: web.md.
Results are {ok, data, warnings, truncated}; if truncated, follow the hint in the result instead of retrying blindly. A missing_dependency error names the program to install (atk doctor lists all).`;
