// Real-data benchmark set: public documents fetched by bench/fetch-data.sh. Ground truths were computed independently of atk
// (pdftotext / python csv / openpyxl, and by eye from rendered pages for the scan and the EIC table). Three tasks keep synthetic
// fixtures because no clean public analogue exists (real leaked secrets, real hostile archives, a DST edge case).
import { copyFileSync, existsSync, linkSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { tasks as synthetic } from './tasks.mjs';

const DATA = path.resolve(import.meta.dirname, 'data');
export const stage = (d, rel, as) => {
  const src = path.join(DATA, rel);
  if (!existsSync(src)) throw new Error(`missing ${src}; run bench/fetch-data.sh`);
  try { linkSync(src, path.join(d, as)); } catch { copyFileSync(src, path.join(d, as)); }
};
export const num = (s) => s.replace(/[,\s$]/g, '');

const real = [
  {
    id: 'nist-page',
    prompt: 'nist.pdf is NIST SP 800-53 Rev. 5. On which PDF page (the cover is page 1) does the definition of control SC-28, "Protection of Information at Rest", begin? Reply with the page number only.',
    setup: (d) => stage(d, 'nist/sp800-53r5.pdf', 'nist.pdf'),
    check: (d, a) => ({ pass: /\b343\b/.test(a), why: 'expected PDF page 343' }),
  },
  {
    id: 'irs-eic',
    prompt: 'irs.pdf is the 1040 instructions. In the Earned Income Credit (EIC) Table, for earned income of at least $25,000 but less than $25,050, what is the credit for a single filer with two qualifying children? Reply with the dollar amount only.',
    setup: (d) => stage(d, 'irs/i1040gi.pdf', 'irs.pdf'),
    check: (d, a) => ({ pass: num(a).includes('6799'), why: 'expected 6,799 (single, 2 children; the 7,152 column is married filing jointly)' }),
  },
  {
    id: 'scan-rule',
    prompt: 'scan.pdf is a scanned book of House rules with no text layer. On PDF page 60, rule 5 says the question "Will the House now consider it?" shall not be put unless it is demanded by whom, or deemed necessary by whom? Answer in one short sentence.',
    setup: (d) => stage(d, 'scan/constitution.pdf', 'scan.pdf'),
    check: (d, a) => ({ pass: /member/i.test(a) && /speaker/i.test(a), why: 'expected: some member, or the Speaker' }),
  },
  {
    id: 'nyc311',
    prompt: 'data.csv is 100,000 NYC 311 requests. (1) How many rows have complaint_type "Noise - Residential" and status "Closed"? (2) Which agency has the most rows? Answer both briefly.',
    setup: (d) => stage(d, 'nyc311/311.csv', 'data.csv'),
    check: (d, a) => ({ pass: num(a).includes('9606') && /NYPD/.test(a), why: 'expected 9606 and NYPD (32,909 rows)' }),
  },
  {
    id: 'census-xlsx',
    prompt: 'pop.xlsx has US county population estimates. By how much did the population of Baldwin County, Alabama grow from the April 1, 2020 estimates base to the July 1, 2024 estimate? Reply with the number only.',
    setup: (d) => stage(d, 'census/co-est2024-pop.xlsx', 'pop.xlsx'),
    check: (d, a) => ({ pass: num(a).includes('29841'), why: 'expected 29,841 (261,608 - 231,767)' }),
  },
  {
    id: 'nasa-fit',
    prompt: 'photo.jpg is a 7 MB space photo that is too big to send to a vision model. Save a version as fit.jpg with no side longer than 1500 px and under 1 MB, keeping the aspect ratio.',
    setup: (d) => stage(d, 'nasa/PIA18033.jpg', 'photo.jpg'),
    check(d) {
      const f = path.join(d, 'fit.jpg');
      if (!existsSync(f)) return { pass: false, why: 'no fit.jpg' };
      const dim = (p) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', p], { encoding: 'utf8' }).trim().split(',').map(Number);
      const [w, h] = dim(f), [W, H] = dim(path.join(d, 'photo.jpg'));
      const ratioOk = Math.abs(w / h - W / H) < 0.02;
      return { pass: Math.max(w, h) <= 1500 && statSync(f).size < 1_000_000 && ratioOk, why: `${w}x${h} (orig ${W}x${H}), ${statSync(f).size} bytes` };
    },
  },
];

export const tasks = [...real, ...synthetic.filter((t) => ['scrub-log', 'zip-safe', 'dst-gap'].includes(t.id))];
