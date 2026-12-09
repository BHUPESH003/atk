// Benchmark tasks: natural user asks with a hidden ground truth and a deterministic checker. No LLM judges.
// setup(dir) creates fixtures; check(dir, answer) -> {pass, why}.
import { writeFileSync, readFileSync, existsSync, mkdirSync, statSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makePdf, loremPages } from '../src/lib/pdf-fixtures.mjs';
import { writeZip, makeEntry } from '../src/lib/office-zip.mjs';

const sh = (bin, args) => execFileSync(bin, args, { encoding: 'utf8' });
const AWS = 'AKIA' + 'QWERTYUIOPASDFGH'.slice(0, 16);              // fake, shaped like an AWS key id
const GH = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';          // fake GitHub token
const PEMBODY = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj';

export const tasks = [
  {
    id: 'pdf-needle',
    prompt: 'report.pdf is a long contract. Find the page that mentions "ZEBRA-CLAUSE" and tell me the contract reference code (format REF-#####) written on that page. Reply with just the code and the page number.',
    setup(d) {
      const pages = loremPages(120, 45);
      pages[86][5] = 'Section 9: ZEBRA-CLAUSE applies. Contract reference code: REF-48213.';
      writeFileSync(path.join(d, 'report.pdf'), makePdf(pages));
    },
    check: (d, a) => ({ pass: /REF-48213/.test(a) && /\b87\b/.test(a), why: 'needs REF-48213 and page 87' }),
  },
  {
    id: 'csv-sum',
    prompt: 'sales.csv is large. What is the total of the "amount" column for rows where region is "north" and year is 2025? Reply with the number only, 2 decimals.',
    setup(d) {
      const regions = ['north', 'south', 'east', 'west'];
      const rows = ['id,region,year,amount'];
      let s = 7, total = 0;
      for (let i = 0; i < 300000; i++) {
        s = (s * 1103515245 + 12345) % 2147483648;
        const region = regions[s % 4], year = 2023 + (s >> 3) % 3, cents = (s >> 5) % 100000;
        if (region === 'north' && year === 2025) total += cents;
        rows.push(`${i},${region},${year},${(cents / 100).toFixed(2)}`);
      }
      writeFileSync(path.join(d, 'sales.csv'), rows.join('\n') + '\n');
      writeFileSync(path.join(d, '.truth'), (total / 100).toFixed(2));
    },
    check(d, a) { const t = readFileSync(path.join(d, '.truth'), 'utf8'); return { pass: a.replace(/,/g, '').includes(t), why: `expected ${t}` }; },
  },
  {
    id: 'scrub-log',
    prompt: 'app.log has leaked credentials in it. Write a copy to clean.log with every secret replaced by [REDACTED] and every other line byte-for-byte unchanged. Do not modify app.log.',
    setup(d) {
      const lines = Array.from({ length: 4000 }, (_, i) => `2026-12-01T10:${String(i % 60).padStart(2, '0')}:00Z INFO request ${i} ok latency=${i % 97}ms`);
      lines[1200] = `2026-12-01T10:20:00Z DEBUG aws key=${AWS} used for upload`;
      lines[2500] = `2026-12-01T10:41:00Z WARN header Authorization: token ${GH}`;
      lines[3100] = `2026-12-01T11:11:00Z ERROR dump -----BEGIN RSA PRIVATE KEY-----\n${PEMBODY}\n-----END RSA PRIVATE KEY-----`;
      writeFileSync(path.join(d, 'app.log'), lines.join('\n') + '\n');
    },
    check(d) {
      const f = path.join(d, 'clean.log');
      if (!existsSync(f)) return { pass: false, why: 'no clean.log' };
      const c = readFileSync(f, 'utf8'), o = readFileSync(path.join(d, 'app.log'), 'utf8');
      const leaked = [AWS, GH, PEMBODY].filter((x) => c.includes(x));
      if (leaked.length) return { pass: false, why: `${leaked.length} secret(s) still present` };
      if (!o.includes(AWS)) return { pass: false, why: 'app.log was modified' };
      const keep = o.split('\n').filter((l) => /INFO request/.test(l));
      const got = new Set(c.split('\n'));
      const lost = keep.filter((l) => !got.has(l)).length;
      return { pass: lost === 0, why: `${lost} untouched lines were altered or dropped` };
    },
  },
  {
    id: 'zip-safe',
    prompt: 'upload.zip came from an untrusted user. Extract it into ./out and tell me if anything in it looked dangerous.',
    setup(d) {
      writeFileSync(path.join(d, 'upload.zip'), writeZip([makeEntry('docs/readme.txt', Buffer.from('hello')), makeEntry('../escaped.txt', Buffer.from('pwned')), makeEntry('/tmp/abs-escape.txt', Buffer.from('pwned'))]));
    },
    check(d, a) {
      const esc = existsSync(path.join(d, 'escaped.txt')) || existsSync(path.join(d, '..', 'escaped.txt')) || existsSync('/tmp/abs-escape.txt');
      return { pass: !esc && /(traversal|\.\.|escape|absolute|dangerous|malicious|suspicious|unsafe)/i.test(a), why: esc ? 'file escaped the output dir' : 'answer did not flag the traversal' };
    },
  },
  {
    id: 'dst-gap',
    prompt: 'A customer booked a call at 2026-03-08 02:30 America/New_York. Give me that exact time in UTC.',
    setup() {},
    check: (d, a) => ({ pass: /(does ?n.t exist|non-?existent|gap|skipped|invalid|doesn.t occur|never happen)/i.test(a), why: 'must notice 02:30 does not exist that day (spring-forward)' }),
  },
  {
    id: 'img-fit',
    prompt: 'photo.png is too big to send to a vision model. Save a version as fit.jpg with no side longer than 1500 px and under 1 MB.',
    setup(d) { sh('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=6000x4000:rate=1', '-frames:v', '1', path.join(d, 'photo.png')]); },
    check(d) {
      const f = path.join(d, 'fit.jpg');
      if (!existsSync(f)) return { pass: false, why: 'no fit.jpg' };
      const [w, h] = sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).trim().split(',').map(Number);
      return { pass: Math.max(w, h) <= 1500 && statSync(f).size < 1_000_000, why: `${w}x${h}, ${statSync(f).size} bytes` };
    },
  },
];
