// dialogues.txt → dialogues.json: node data/build-dialogues.mjs
// @Chủ đề|Tên bài|Người nói cùng|Tình huống · *cụm từ=nghĩa; … · dòng thường = máy nói · dòng ">" = người dùng đọc
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url), TOPICS = ['Daily', 'Work', 'Travel', 'Social'];
let words = null;
try { words = new Set(Object.keys((await import(process.env.CMU || 'cmu-pronouncing-dictionary')).dictionary)); } catch (e) { console.log('(không có từ điển, bỏ qua kiểm tra chính tả)'); }
const homo = JSON.parse(readFileSync(at('homophones.json')));
const all = [], errs = [];
for (const block of readFileSync(at('dialogues.txt'), 'utf8').split(/\n\s*\n/).filter(b => b.trim())) {
  const [head, ph, ...lines] = block.trim().split('\n').map(x => x.trim());
  const [topic, title, who, scene] = head.slice(1).split('|');
  const d = { id: title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''), topic, title, who, scene,
    phrases: ph.slice(1).split(';').map(p => p.trim().split('=')), lines: lines.map(l => l.replace(/^>/, '')) };
  const bad = m => errs.push(`${title}: ${m}`);
  if (!TOPICS.includes(topic) || !who || !scene) bad('dòng đầu sai');
  lines.forEach((l, i) => { if (l.startsWith('>') !== (i % 2 === 1)) bad(`sai lượt ở "${l}"`); });
  const mine = d.lines.filter((_, i) => i % 2), his = d.lines.filter((_, i) => !(i % 2));
  if ([mine, his].some(x => x.length < 5 || x.length > 7)) bad(`số lượt ${his.length}/${mine.length}`);
  for (const l of mine) {
    if (/[0-9$%-]/.test(l)) bad(`câu người dùng có số/ký hiệu: ${l}`);
    if (l.split(' ').length > 18) bad(`câu dài: ${l}`);
  }
  for (const l of d.lines) {
    if ((l.match(/[.?!]/g) || []).length > 4 || !/[.?!]$/.test(l)) bad(`dấu câu: ${l}`);
    if (words) for (const w of l.toLowerCase().match(/[a-z']+/g)) if (!words.has(w)) bad(`từ lạ "${w}"`);
  }
  if (d.phrases.length !== 3) bad('cần 3 cụm từ');
  for (const [en, vi] of d.phrases) if (!vi || !d.lines.join(' ').toLowerCase().includes(en.toLowerCase())) bad(`cụm từ không có trong bài: ${en}`);
  all.push(d);
}
if (new Set(all.map(d => d.id)).size !== all.length) errs.push('trùng id');
const by = TOPICS.map(t => all.filter(d => d.topic === t)), out = [];
for (let i = 0; out.length < all.length; i++) for (const l of by) if (l[i]) out.push(l[i]); // xen kẽ chủ đề
console.log(errs.join('\n') || 'OK', '|', out.length, 'hội thoại', by.map(l => l.length).join('/'), '|', out.reduce((n, d) => n + d.lines.length, 0), 'lượt');
if (errs.length) process.exit(1);
writeFileSync(at('dialogues.json'), '[\n' + out.map(d => JSON.stringify(d)).join(',\n') + '\n]\n');
