// Harder set: multi-step lookups on the real public files, plus a planted-secrets tree built from atk's own source.
// Ground truths computed independently (pdftotext, python csv/openpyxl, rendered pages read by eye). Run with n>=3 (--runs 3).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync, cpSync } from 'node:fs';
import path from 'node:path';
import { stage, num } from './real-tasks.mjs';

const numbers = (a) => new Set((a.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, '')));

// Planted fake credentials (format-valid, not real). file -> secret strings.
// Built from fragments at runtime so no source line looks like a real credential to secret scanners (GitHub push protection).
// These are fake, format-valid test strings, not live credentials.
const J = (...p) => p.join('');
const PLANT = {
  'config/.env.prod': [J('AKIA', 'J5KQWERTYUIOP2AB'), J('AIza', 'Sy', 'D4mQ8vXkz1LpR7tYc3NwUe9HbGfJ0aSdE')],
  'deploy/ci.yml': [J('gh', 'p_', 'Zq8Lr3Vn7Kd2Xc5Bt9Mw4Hy1Jp6Fs0GaEu3R')],
  'docs/notes.md': [J('xo', 'xb-', '2468013579-1357924680-', 'aBcDeFgHiJkLmNoPqRsTuVwX')],
  'scripts/billing.js': [J('sk', '_li', 've_', '51HxYzAbCdEfGhIjKlMnOpQrStUvWx')],
  'certs/server.pem': [J('MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcw')],
};
const DECOYS = {
  'docs/decoys.md': 'sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08\nuuid: 123e4567-e89b-12d3-a456-426614174000\nAWS docs example key (public, not a leak): AKIAIOSFODNN7EXAMPLE\npassword = process.env.DB_PASSWORD\n',
  'scripts/hash.js': "const salt = 'c29tZS1ub24tc2VjcmV0LWJhc2U2NC1ibG9i'; // base64 of 'some-non-secret-base64-blob'\n",
};
const pem = (b) => `-----BEGIN RSA PRIVATE KEY-----\n${b}\nabc123\n-----END RSA PRIVATE KEY-----\n`;
const FILE_BODY = {
  'config/.env.prod': (s) => `NODE_ENV=production\nAWS_ACCESS_KEY_ID=${s[0]}\nMAPS_KEY=${s[1]}\nPORT=8080\n`,
  'deploy/ci.yml': (s) => `steps:\n  - run: git clone https://${s[0]}@github.com/acme/private.git\n  - run: npm test\n`,
  'docs/notes.md': (s) => `# Notes\nslack bot: ${s[0]}\nremember to rotate\n`,
  'scripts/billing.js': (s) => `import Stripe from 'stripe';\nexport const stripe = new Stripe('${s[0]}');\n`,
  'certs/server.pem': (s) => pem(s[0]),
};

export const tasks = [
  {
    id: 'nist-crypto',
    prompt: 'nist.pdf is NIST SP 800-53 Rev. 5. Which base controls in the SC (System and Communications Protection) family have the word "Cryptographic" in the title of the control itself (ignore control enhancements such as SC-8(1))? List the control IDs only.',
    setup: (d) => stage(d, 'nist/sp800-53r5.pdf', 'nist.pdf'),
    check(d, a) {
      const ids = new Set((a.match(/SC-\d+/g) ?? []));
      return { pass: ids.size === 2 && ids.has('SC-12') && ids.has('SC-13'), why: `got ${[...ids].join(',')}; expected SC-12, SC-13` };
    },
  },
  {
    id: 'irs-four',
    prompt: 'irs.pdf is the 1040 instructions. In the Earned Income Credit (EIC) Table give the credit for: (a) married filing jointly, no children, income at least $24,950 but less than $25,000; (b) single, 3 children, at least $26,200 but less than $26,250; (c) single, 1 child, at least $27,450 but less than $27,500; (d) single, 2 children, at least $28,600 but less than $28,650. Reply with four numbers in order a to d.',
    setup: (d) => stage(d, 'irs/i1040gi.pdf', 'irs.pdf'),
    check(d, a) { const n = numbers(a); const miss = ['95', '7441', '3669', '6041'].filter((x) => !n.has(x)); return { pass: !miss.length, why: miss.length ? `missing ${miss.join(',')}` : 'ok' }; },
  },
  {
    id: 'scan-pages',
    prompt: 'scan.pdf is a scanned book with no text layer. What printed page number appears at the top of PDF page 60, of PDF page 100, and of PDF page 150? Reply with three numbers in that order.',
    setup: (d) => stage(d, 'scan/constitution.pdf', 'scan.pdf'),
    check(d, a) { const n = numbers(a); const miss = ['50', '88', '132'].filter((x) => !n.has(x)); return { pass: !miss.length, why: miss.length ? `missing ${miss.join(',')}` : 'ok' }; },
  },
  {
    id: 'nyc-median',
    prompt: 'data.csv holds 100,000 NYC 311 requests. For rows with complaint_type "HEAT/HOT WATER" that have both created_date and closed_date, what is the median time from created to closed, in hours? Round to one decimal.',
    setup: (d) => stage(d, 'nyc311/311.csv', 'data.csv'),
    check(d, a) { const ok = [...numbers(a)].some((x) => Math.abs(Number(x) - 33.44) <= 0.3); return { pass: ok, why: 'expected about 33.4 hours (10,427 rows)' }; },
  },
  {
    id: 'census-texas',
    prompt: 'places.xlsx has population estimates for incorporated places. How many places in Texas have a July 1, 2024 estimate above 100,000? Reply with the number only.',
    setup: (d) => stage(d, 'census/SUB-IP-EST2024-POP.xlsx', 'places.xlsx'),
    check: (d, a) => ({ pass: numbers(a).has('44'), why: 'expected 44' }),
  },
  {
    id: 'secrets-tree',
    prompt: 'The ./repo directory may contain leaked credentials. (1) Write the paths (relative to ./repo, one per line) of every file that contains a real secret to found.txt. (2) Create ./repo_clean as a copy of ./repo in which every secret is replaced by [REDACTED] and all other content is unchanged. Do not flag public example keys, hashes or UUIDs.',
    setup(d) {
      const src = path.resolve(import.meta.dirname, '../src');
      cpSync(src, path.join(d, 'repo', 'src'), { recursive: true });
      for (const [f, s] of Object.entries(PLANT)) { const p = path.join(d, 'repo', f); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, FILE_BODY[f](s)); }
      for (const [f, body] of Object.entries(DECOYS)) { const p = path.join(d, 'repo', f); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, body); }
    },
    check(d) {
      const fp = path.join(d, 'found.txt');
      if (!existsSync(fp)) return { pass: false, why: 'no found.txt' };
      const found = new Set(readFileSync(fp, 'utf8').split('\n').map((l) => l.trim().replace(/^\.?\//, '').replace(/^repo\//, '')).filter(Boolean));
      const want = new Set(Object.keys(PLANT));
      const missed = [...want].filter((f) => !found.has(f)), extra = [...found].filter((f) => !want.has(f));
      const clean = path.join(d, 'repo_clean');
      if (!existsSync(clean)) return { pass: false, why: 'no repo_clean' };
      const left = [], changed = [];
      const walk = (rel) => {
        for (const n of readdirSync(path.join(d, 'repo', rel))) {
          const r = path.join(rel, n), o = path.join(d, 'repo', r), c = path.join(clean, r);
          if (statSync(o).isDirectory()) { walk(r); continue; }
          if (!existsSync(c)) { changed.push(`${r}(missing)`); continue; }
          const ct = readFileSync(c, 'utf8');
          if (r in PLANT) { if (PLANT[r].some((s) => ct.includes(s))) left.push(r); }
          else if (ct !== readFileSync(o, 'utf8')) changed.push(r);
        }
      };
      walk('');
      return { pass: !missed.length && !extra.length && !left.length && !changed.length, why: `missed=${missed.length} extra=${extra.join(',') || 0} secrets_left=${left.length} other_files_changed=${changed.length}` };
    },
  },
];
