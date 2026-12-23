// Kiểm tra file nội dung: node data/validate.mjs
import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const sounds = JSON.parse(readFileSync(new URL('sounds.json', dir)));
const content = JSON.parse(readFileSync(new URL('content.json', dir)));
const all = new Set(sounds.rows.flat());
const errs = [];
const need = (c, id, k, n) => { if (!Array.isArray(c[k]) || c[k].length < n) errs.push(`${id}: cần ít nhất ${n} mục trong "${k}"`); };
for (const [id, c] of Object.entries(content)) {
  if (!all.has(id)) errs.push(`${id}: không có trong lưới âm (sounds.json)`);
  if (!c.eg) errs.push(`${id}: thiếu "eg"`);
  need(c, id, 'pairs', 15); need(c, id, 'words', 20); need(c, id, 'sents', 20);
  for (const k of ['pairs', 'words', 'sents']) {
    const keys = (c[k] || []).map(x => (k === 'pairs' ? x[0] + '/' + x[1] : x[0]));
    if (new Set(keys).size !== keys.length) errs.push(`${id}: có mục trùng trong "${k}"`);
  }
  for (const p of c.pairs || []) {
    if (p.length !== 4 || p.some(x => !x)) errs.push(`${id}: cặp từ sai định dạng ${JSON.stringify(p)}`);
    else if (p[0].toLowerCase() === p[1].toLowerCase()) errs.push(`${id}: cặp từ trùng nhau ${p[0]}`);
  }
  for (const w of c.words || []) {
    if (w.length < 4 || w.slice(0, 4).some(x => !x)) { errs.push(`${id}: từ sai định dạng ${JSON.stringify(w)}`); continue; }
    if (!w[0].toLowerCase().includes(w[3])) errs.push(`${id}: "${w[0]}" không chứa phần tô sáng "${w[3]}"`);
  }
  for (const s of c.sents || []) {
    if (s.length !== 3 || s.some(x => !x) || !s[2].length) errs.push(`${id}: câu sai định dạng ${JSON.stringify(s)}`);
    else if (s[0].split(/\s+/).length < 3 || s[0].split(/\s+/).length > 12) errs.push(`${id}: câu quá ngắn/dài: ${s[0]}`);
  }
}
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
console.log(`OK: ${Object.keys(content).length} âm có nội dung / ${all.size} âm trong lưới`);
