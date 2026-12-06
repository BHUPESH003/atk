// Every file in src/tools/ exports `meta` ({id:'domain.tool', summary, input:{prop:{type,description}}}) and `run(input)`.
// Adapters (CLI now, MCP later) only talk to this module, so logic lives in exactly one place.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools');

export async function tools() {
  const out = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()) {
    const m = await import(path.join(dir, f));
    out.push({ ...m.meta, run: m.run });
  }
  return out;
}

export async function search(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return (await tools()).filter((t) => words.every((w) => `${t.id} ${t.summary}`.toLowerCase().includes(w)));
}

// ponytail: coerces only number/boolean; no full JSON-schema validation. Add ajv when inputs get nested.
export async function call(id, input = {}) {
  const t = (await tools()).find((t) => t.id === id);
  if (!t) return { ok: false, error: { code: 'unknown_tool', message: `no tool ${id}` } };
  const clean = {};
  for (const [k, v] of Object.entries(input)) {
    const type = t.input?.[k]?.type;
    clean[k] = type === 'number' ? Number(v) : type === 'boolean' ? v === true || v === 'true' : v;
  }
  try {
    return await t.run(clean);
  } catch (e) {
    return { ok: false, error: { code: 'tool_error', message: String(e?.message ?? e) } };
  }
}
