// Deterministic summariser for huge command/test/log output. Evidence level C: motivated by claude-code issue #12054
// (untruncated tool output); NO benchmark shows that a summary helps an agent. See docs/tools/exact-logsum.md.
import { createReadStream } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { ok, fail, inputFile } from '../lib/run.mjs';
import { summariser, fit } from '../lib/logsum-core.mjs';

export const meta = {
  id: 'exact.logsum',
  summary: 'Summarise huge command, test or log output: head/tail, repeated lines, masked-template groups, all distinct error lines, stack traces, exit code hint, within a char cap',
  input: {
    text: { type: 'string', description: 'Output to summarise (or pipe via stdin)' },
    path: { type: 'string', description: 'File to summarise, streamed line by line (cap 200 MB); used when text is absent' },
    max_chars: { type: 'number', description: 'Cap on the compact JSON size of the summary (default 6000). Errors are never dropped' },
    head: { type: 'number', description: 'First lines to keep (default 15)' },
    tail: { type: 'number', description: 'Last lines to keep (default 25)' },
    max_groups: { type: 'number', description: 'Max repeated-line / template groups / warnings listed (default 20)' },
    max_errors: { type: 'number', description: 'Max distinct error messages listed, first by line number (default 50)' },
  },
};

const num = (v, d, min = 0) => (v === undefined || v === '' || v === null ? d : Number.isFinite(+v) && +v >= min ? Math.floor(+v) : NaN);

export async function run(input = {}) {
  const opts = { maxChars: num(input.max_chars, 6000, 200), head: num(input.head, 15), tail: num(input.tail, 25), maxGroups: num(input.max_groups, 20), maxErrors: num(input.max_errors, 50, 1) };
  for (const [k, v] of Object.entries(opts)) if (Number.isNaN(v)) return fail('bad_input', `${k} is not a valid number (max_chars >= 200, max_errors >= 1, others >= 0)`);
  const s = summariser(opts);
  let bytes, source;
  if (typeof input.text === 'string' && input.text !== '') {
    bytes = Buffer.byteLength(input.text); source = 'text';
    const lines = input.text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    for (const l of lines) s.feed(l);
  } else if (input.path) {
    const f = inputFile(input.path, { maxBytes: 200 * 1024 * 1024 });
    if (f.error) return f.error;
    bytes = f.size; source = 'path';
    const dec = new StringDecoder('utf8');
    let carry = '';
    try {
      for await (const chunk of createReadStream(f.path)) {
        const parts = (carry + dec.write(chunk)).split('\n');
        carry = parts.pop();
        if (carry.length > 8000) carry = carry.slice(0, 8000); // ponytail: a single endless line is cut at 8000 chars
        for (const l of parts) s.feed(l);
      }
      carry += dec.end();
    } catch (e) { return fail('tool_failed', `read failed: ${e.message}`); }
    if (carry) s.feed(carry);
  } else return fail('bad_input', 'text or path is required');
  const data = s.finish({ bytes, source });
  const { omitted, errorsExceedCap } = fit(data, opts.maxChars);
  const errCut = data.errors.distinct_messages > data.errors.listed.length;
  const warnings = [];
  if (errCut) warnings.push(`${data.errors.distinct_messages - data.errors.listed.length} more distinct error messages not listed; retry with a larger max_errors`);
  if (errorsExceedCap) warnings.push('error list alone exceeds max_chars; errors are never dropped, so the cap was exceeded');
  data.omitted = Object.keys(omitted).length ? omitted : undefined;
  data.summary_chars = JSON.stringify(data).length;
  data.evidence = 'C: no benchmark shows a summary improves agent outcomes; the guarantee is only that distinct error messages and the first error survive';
  return ok(data, { warnings, truncated: errCut || errorsExceedCap || !!data.omitted || data.lines > data.head.length + data.tail.length });
}
