// Inspect an .xlsx before touching it: sheets, used ranges, merged cells, formulas vs cached values, exact cell reads,
// and a LibreOffice recalculation check. Python + openpyxl run a FIXED script; user input goes in as JSON on stdin only.
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, openSync, readSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, fail, run as runBin, which, inputFile } from '../lib/run.mjs';

export const meta = {
  id: 'doc.xlsx',
  summary: 'Inspect an Excel .xlsx: sheets, used ranges, merged cells, formulas vs cached values, read exact cells (cached value + formula + number format), recalc check',
  input: {
    path: { type: 'string', description: 'Input .xlsx/.xlsm (xls and xlsb are unsupported)' },
    op: { type: 'string', description: 'inspect (default) | cells | recalc_check' },
    sheet: { type: 'string', description: 'cells: sheet name' },
    range: { type: 'string', description: 'cells: A1 or A1:D20 (max 500 cells)' },
    preview_rows: { type: 'number', description: 'inspect: rows previewed per sheet (default 5, max 50)' },
    preview_cols: { type: 'number', description: 'inspect: columns previewed per sheet (default 12, max 50)' },
    max_scan_rows: { type: 'number', description: 'rows scanned per sheet for formula counts (default 50000)' },
  },
  needs: [
    { py: 'openpyxl', hint: 'pip install openpyxl', license: 'MIT, dormant since 2024-06-28' },
    { bin: 'soffice', optional: true, hint: 'apt install libreoffice-calc (recalc_check only)', license: 'GPL, subprocess only' },
  ],
};

const PY = String.raw`
import sys, json, zipfile, math, datetime
try:
    import openpyxl
    from openpyxl.utils import range_boundaries
except ImportError:
    print(json.dumps({"error": "missing_openpyxl"})); sys.exit(0)

def js(v, n=200):
    if v is None or isinstance(v, (bool, int)): return v
    if isinstance(v, float): return v if math.isfinite(v) else str(v)
    if isinstance(v, (datetime.datetime, datetime.date, datetime.time)): return v.isoformat()
    s = str(v)
    return s if len(s) <= n else s[:n] + "...(" + str(len(s)) + " chars)"

def ftext(c):
    v = c.value
    return js(getattr(v, "text", v), 500)

def main(req):
    path, op = req["path"], req["op"]
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        if sum(i.file_size for i in infos) > 600 * 1024 * 1024:
            return {"error": "too_large", "message": "xlsx expands to more than 600 MB"}
        names = [i.filename for i in infos]
    ro = req["size"] > 5 * 1024 * 1024
    load = lambda d: openpyxl.load_workbook(path, read_only=ro, data_only=d, keep_links=False)
    wbf = load(False)
    if op == "cells":
        wbv = load(True)
        if req["sheet"] not in wbf.sheetnames:
            return {"error": "bad_input", "message": "no such sheet", "sheets": wbf.sheetnames}
        c0, r0, c1, r1 = range_boundaries(req["range"])
        if (c1 - c0 + 1) * (r1 - r0 + 1) > 500:
            return {"error": "bad_input", "message": "range exceeds 500 cells"}
        out, empty = [], 0
        rows = zip(wbf[req["sheet"]].iter_rows(min_row=r0, max_row=r1, min_col=c0, max_col=c1),
                   wbv[req["sheet"]].iter_rows(min_row=r0, max_row=r1, min_col=c0, max_col=c1))
        for rf, rv in rows:
            for cf, cv in zip(rf, rv):
                is_f = getattr(cf, "data_type", None) == "f"
                if cf.value is None and cv.value is None:
                    empty += 1; continue
                d = {"cell": cf.coordinate, "value": js(cv.value), "number_format": getattr(cf, "number_format", None)}
                if is_f:
                    d["formula"] = ftext(cf)
                    if cv.value is None: d["uncached"] = True
                out.append(d)
        return {"sheet": req["sheet"], "range": req["range"], "cells": out, "empty_cells_omitted": empty}
    wbv = load(True)
    maxrows = req["max_scan_rows"]
    if op == "inspect":
        sheets = []
        for wsf in wbf.worksheets[:30]:
            wsv = wbv[wsf.title]
            try: dim = wsf.calculate_dimension() if ro else wsf.dimensions
            except Exception: dim = None
            nr, nc = wsf.max_row, wsf.max_column
            lim = min(maxrows, nr or maxrows)
            nf = nu = scanned = 0
            prev = []
            for rf, rv in zip(wsf.iter_rows(max_row=lim), wsv.iter_rows(max_row=lim)):
                scanned += 1
                if scanned <= req["preview_rows"]:
                    vals = [js(c.value, 60) for c in rv[:req["preview_cols"]]]
                    while vals and vals[-1] is None: vals.pop()
                    prev.append(vals)
                for cf, cv in zip(rf, rv):
                    if getattr(cf, "data_type", None) == "f":
                        nf += 1
                        if cv.value is None: nu += 1
            s = {"name": wsf.title, "state": wsf.sheet_state, "dimension": dim,
                 "n_rows": nr, "n_cols": nc,
                 "formula_cells": nf, "formulas_without_cached_value": nu, "preview": prev}
            if (nr and nr > maxrows) or (nr is None and scanned >= maxrows):
                s["scanned_rows_limit"] = maxrows
            if ro:
                s["merged_ranges"] = s["data_validations"] = None
            else:
                mr = sorted(str(r) for r in wsf.merged_cells.ranges)
                s["merged_count"] = len(mr); s["merged_ranges"] = mr[:20]
                s["data_validations"] = len(wsf.data_validations.dataValidation)
            sheets.append(s)
        dno = wbf.defined_names  # openpyxl >=3.1: dict-like; 3.0.x (Debian): DefinedNameList
        pairs = list(dno.items()) if hasattr(dno, "items") else [(d.name, d) for d in dno.definedName]
        dn = [{"name": k, "refers_to": js(v.attr_text, 200)} for k, v in sorted(pairs, key=lambda kv: kv[0])]
        return {"sheet_count": len(wbf.sheetnames), "sheets_listed": len(sheets), "sheets": sheets,
                "defined_names": dn[:50], "defined_names_count": len(dn),
                "has_external_links": any(n.startswith("xl/externalLinks/") for n in names),
                "read_only_mode": ro, "openpyxl": openpyxl.__version__}
    # compare: recalculated copy given as req["recalc"]
    wbr = openpyxl.load_workbook(req["recalc"], read_only=True, data_only=True, keep_links=False)
    mism, total, nf, nu = [], 0, 0, 0
    for wsf in wbf.worksheets:
        if wsf.title not in wbr.sheetnames: continue
        wsv, wsr = wbv[wsf.title], wbr[wsf.title]
        lim = min(maxrows, wsf.max_row or maxrows)
        for rf, rv, rr in zip(wsf.iter_rows(max_row=lim), wsv.iter_rows(max_row=lim), wsr.iter_rows(max_row=lim)):
            for cf, cv, cr in zip(rf, rv, rr):
                if getattr(cf, "data_type", None) != "f": continue
                nf += 1
                if cv.value is None:
                    nu += 1; continue
                a, b = cv.value, cr.value
                num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
                same = math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12) if num(a) and num(b) else a == b
                if not same:
                    total += 1
                    if len(mism) < 50:
                        mism.append({"sheet": wsf.title, "cell": cf.coordinate, "formula": ftext(cf),
                                     "cached": js(a), "recalculated": js(b)})
    return {"formula_cells": nf, "uncached_formulas": nu, "mismatch_count": total, "mismatches": mism}

try:
    res = main(json.load(sys.stdin))
except zipfile.BadZipFile:
    res = {"error": "bad_input", "message": "not a valid xlsx (corrupt zip)"}
except Exception as e:
    res = {"error": "tool_failed", "message": (type(e).__name__ + ": " + str(e))[:300]}
print(json.dumps(res))
`;

const XCU = '<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>';

const RANGE = /^([A-Za-z]{1,3})([1-9][0-9]{0,6})(?::([A-Za-z]{1,3})([1-9][0-9]{0,6}))?$/;
const colNum = (s) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const clampInt = (v, d, lo, hi) => { const n = Math.floor(Number(v ?? d)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function magic(p) {
  const fd = openSync(p, 'r'), b = Buffer.alloc(2);
  try { readSync(fd, b, 0, 2, 0); } finally { closeSync(fd); }
  return b.toString('latin1');
}

async function py(req, timeout = 60_000) {
  const r = await runBin('python3', ['-P', '-c', PY], { input: JSON.stringify(req), timeout, maxBytes: 4_000_000 });
  if (r.missing) return { err: fail('missing_dependency', 'python3 not found on PATH', { binary: 'python3' }) };
  if (r.killedBy === 'timeout') return { err: fail('timeout', 'python/openpyxl timed out') };
  let j;
  try { j = JSON.parse(r.stdout); } catch { return { err: fail('tool_failed', `python failed: ${(r.stderr || r.stdout).slice(-300)}`) }; }
  if (j.error === 'missing_openpyxl') return { err: fail('missing_dependency', 'python module openpyxl not installed', { hint: 'pip install openpyxl' }) };
  if (j.error) { const { error, message, ...rest } = j; return { err: fail(error, message ?? error, rest) }; }
  return { j };
}

export async function run(input) {
  const op = input.op ?? 'inspect';
  if (!['inspect', 'cells', 'recalc_check'].includes(op)) return fail('bad_input', 'op must be inspect, cells or recalc_check');
  const f = inputFile(input.path, { maxBytes: 100 * 1024 * 1024 });
  if (f.error) return f.error;
  const ext = path.extname(f.path).toLowerCase();
  if (['.xls', '.xlsb', '.ods', '.csv'].includes(ext)) return fail('unsupported', `${ext} is not supported (xlsx/xlsm only); convert it first`);
  if (magic(f.path) !== 'PK') return fail('unsupported', 'not an OOXML (zip) workbook; xls/xlsb are unsupported');
  const base = { path: f.path, size: f.size, op, max_scan_rows: clampInt(input.max_scan_rows, 50000, 100, 1_000_000) };

  if (op === 'cells') {
    const m = RANGE.exec(String(input.range ?? '').trim());
    if (!input.sheet || !m) return fail('bad_input', 'cells needs sheet and range like A1 or A1:D20');
    const [c0, r0, c1, r1] = [colNum(m[1]), +m[2], colNum(m[3] ?? m[1]), +(m[4] ?? m[2])];
    if (c0 > 16384 || c1 > 16384 || r1 > 1048576 || c1 < c0 || r1 < r0) return fail('bad_input', 'range is outside the worksheet or reversed');
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > 500) return fail('bad_input', 'range exceeds 500 cells; split it');
    const { err, j } = await py({ ...base, sheet: String(input.sheet), range: String(input.range).trim().toUpperCase() });
    return err ?? ok(j);
  }

  if (op === 'inspect') {
    const { err, j } = await py({ ...base, preview_rows: clampInt(input.preview_rows, 5, 0, 50), preview_cols: clampInt(input.preview_cols, 12, 1, 50) });
    if (err) return err;
    const warnings = [];
    if (j.read_only_mode) warnings.push('file over 5 MB: read-only mode, merged ranges and data validations not reported');
    if (j.sheet_count > j.sheets_listed) warnings.push(`only first ${j.sheets_listed} of ${j.sheet_count} sheets listed`);
    if (j.sheets.some((s) => s.scanned_rows_limit)) warnings.push('some sheets exceed max_scan_rows: formula counts cover only the scanned rows');
    return ok(j, { warnings, truncated: j.sheet_count > j.sheets_listed });
  }

  // recalc_check
  if (!which('soffice')) return fail('missing_dependency', 'soffice not found on PATH (needed for recalc_check)', { binary: 'soffice', hint: 'apt install libreoffice-calc' });
  const tmp = mkdtempSync(path.join(tmpdir(), 'atk-xlsx-'));
  try {
    copyFileSync(f.path, path.join(tmp, 'in.xlsx'));
    // fresh profile that forces "always recalculate" for OOXML on load (default is to trust cached values)
    mkdirSync(path.join(tmp, 'profile', 'user'), { recursive: true });
    writeFileSync(path.join(tmp, 'profile', 'user', 'registrymodifications.xcu'), XCU);
    const r = await runBin('soffice', [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--convert-to', 'xlsx', '--outdir', path.join(tmp, 'out'), path.join(tmp, 'in.xlsx')], { timeout: 120_000, maxBytes: 200_000 });
    if (r.killedBy === 'timeout') return fail('timeout', 'soffice timed out');
    const outFile = path.join(tmp, 'out', 'in.xlsx');
    try { magic(outFile); } catch { return fail('tool_failed', `soffice produced no output: ${(r.stderr || r.stdout).slice(-300)}`); }
    const { err, j } = await py({ ...base, recalc: outFile }, 120_000);
    if (err) return err;
    const w = j.uncached_formulas ? [`${j.uncached_formulas} formula cell(s) have no cached value (never calculated): they cannot be compared; open and save in a spreadsheet app`] : [];
    return ok({ ...j, engine: 'LibreOffice headless' }, { warnings: [...w, 'LibreOffice and Excel can differ on a few functions; a mismatch means cached and recalculated values disagree, not necessarily that the cache is wrong'], truncated: j.mismatch_count > j.mismatches.length });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
