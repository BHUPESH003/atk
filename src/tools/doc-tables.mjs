// Table extraction with pdfplumber (MIT) via a fixed python script. Quality varies a lot by PDF (see docs/tools/doc-tables.md).
import { ok, fail, inputFile, run as exec, missing } from '../lib/run.mjs';
import { parseRanges } from '../lib/pdf-common.mjs';

export const meta = {
  id: 'doc.tables',
  summary: 'Extract tables from PDF pages as rows of cells (pdfplumber); quality varies, check the result',
  input: {
    path: { type: 'string', description: 'PDF file path' },
    pages: { type: 'string', description: 'e.g. "1-3,7" (default "1-5")' },
    max_tables: { type: 'number', description: 'default 20' },
    max_rows: { type: 'number', description: 'rows kept per table (default 200)' },
  },
  needs: [{ py: 'pdfplumber', hint: 'pip install pdfplumber', license: 'MIT' }],
};

// Fixed source. User input arrives only as JSON on stdin; nothing is interpolated into this string.
export const SCRIPT = `
import sys, json
req = json.load(sys.stdin)
try:
    import pdfplumber
except ImportError:
    print(json.dumps({"error": "missing_dependency"})); sys.exit(0)
out = {"tables": [], "skipped_pages": [], "table_cap_hit": False, "row_cap_hit": False, "page_count": 0, "version": getattr(pdfplumber, "__version__", "")}
try:
    with pdfplumber.open(req["path"]) as pdf:
        out["page_count"] = len(pdf.pages)
        for p in req["pages"]:
            if p < 1 or p > len(pdf.pages):
                out["skipped_pages"].append(p); continue
            for i, t in enumerate(pdf.pages[p-1].extract_tables()):
                if len(out["tables"]) >= req["max_tables"]:
                    out["table_cap_hit"] = True; break
                rows = [["" if c is None else str(c) for c in r] for r in t]
                if len(rows) > req["max_rows"]:
                    out["row_cap_hit"] = True
                out["tables"].append({"page": p, "index": i, "n_rows": len(rows), "n_cols": max((len(r) for r in rows), default=0), "rows": rows[:req["max_rows"]]})
            if out["table_cap_hit"]: break
except Exception as e:
    msg = str(e)
    kind = "encrypted" if "password" in msg.lower() or "encrypt" in msg.lower() else "failed"
    print(json.dumps({"error": kind, "message": msg[:300]})); sys.exit(0)
print(json.dumps(out))
`;

export async function run(input) {
  const f = inputFile(input.path);
  if (f.error) return f.error;
  const maxTables = input.max_tables === undefined ? 20 : Number(input.max_tables);
  const maxRows = input.max_rows === undefined ? 200 : Number(input.max_rows);
  if (!Number.isInteger(maxTables) || maxTables < 1 || maxTables > 200) return fail('bad_input', 'max_tables must be an integer 1-200');
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 5000) return fail('bad_input', 'max_rows must be an integer 1-5000');
  const pr = parseRanges(input.pages ?? '1-5');
  if (pr.error) return fail('bad_input', pr.error);
  let pages = pr.pages;
  const warnings = [...pr.warnings];
  if (pages.length > 50) { warnings.push('limited to the first 50 pages'); pages = pages.slice(0, 50); }
  const r = await exec('python3', ['-c', SCRIPT], {
    timeout: 120_000, maxBytes: 20_000_000,
    env: { ...process.env, PYTHONSAFEPATH: '1' },
    input: JSON.stringify({ path: f.path, pages, max_tables: maxTables, max_rows: maxRows }),
  });
  if (r.missing) return missing('python3', 'install python3');
  if (r.killedBy === 'timeout') return fail('timeout', 'table extraction timed out');
  if (r.truncated) return fail('too_large', 'table output exceeded the byte cap; request fewer pages');
  let j;
  try { j = JSON.parse(r.stdout); } catch { return fail('tool_failed', 'python helper gave no valid JSON', { detail: r.stderr.slice(0, 300) }); }
  if (j.error === 'missing_dependency') return missing('python module pdfplumber', 'pip install pdfplumber');
  if (j.error === 'encrypted') return fail('unsupported', 'PDF is encrypted (passwords are not supported)', { encrypted: true });
  if (j.error) return fail('tool_failed', 'pdfplumber could not read the file (corrupt or not a PDF)', { detail: j.message });
  if (j.skipped_pages.length) warnings.push(`pages beyond the page count (${j.page_count}) skipped: ${j.skipped_pages.join(',')}`);
  if (j.table_cap_hit) warnings.push('max_tables reached; more tables exist, request later pages');
  if (j.row_cap_hit) warnings.push('some tables have more rows than max_rows; n_rows is the full count');
  if (!j.tables.length) warnings.push('no tables detected; pdfplumber only finds ruled/aligned tables, and scanned pages need doc.ocr first');
  warnings.push('table detection quality varies by PDF; verify against the page text');
  return ok({
    tables: j.tables, n_tables: j.tables.length, truncated_tables: j.table_cap_hit, truncated_rows: j.row_cap_hit,
    engine: `pdfplumber ${j.version}`.trim(),
  }, { warnings, truncated: j.table_cap_hit || j.row_cap_hit });
}
