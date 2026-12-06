// Bytes, code points, grapheme clusters, words and lines in one call. Deliberately small: it exists to prove the
// registry/CLI shape. Low strategic priority (see docs/OBJECTIVE.md: shell `wc` covers most counting); tokens are
// not included because no tokenizer is bundled.
export const meta = {
  id: 'exact.measure',
  summary: 'Exact bytes, code points, grapheme clusters, words and lines of a text',
  input: { text: { type: 'string', description: 'Text to measure (or pipe via stdin)' } },
};

export async function run({ text }) {
  if (typeof text !== 'string') return { ok: false, error: { code: 'bad_input', message: 'text is required' } };
  const seg = (g) => [...new Intl.Segmenter('en', { granularity: g }).segment(text)];
  return {
    ok: true,
    data: {
      bytes: Buffer.byteLength(text, 'utf8'),
      codepoints: [...text].length,
      graphemes: seg('grapheme').length,
      words: seg('word').filter((s) => s.isWordLike).length,
      lines: text === '' ? 0 : text.split(/\r\n|\r|\n/).length - (/(\r\n|\r|\n)$/.test(text) ? 1 : 0),
    },
    warnings: [],
    truncated: false,
  };
}
