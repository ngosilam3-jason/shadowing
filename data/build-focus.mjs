// Đánh dấu trong mỗi câu những từ chứa âm đang luyện (phần tử thứ 3) và tạo danh sách từ đồng âm.
// Chạy lại khi thêm nội dung:
//   npm i --prefix /tmp/cmu cmu-pronouncing-dictionary && node data/build-focus.mjs /tmp/cmu/node_modules/cmu-pronouncing-dictionary/index.js
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { norm } from '../js/score.js';
const { dictionary: D } = await import(pathToFileURL(process.argv[2]));
const file = new URL('content.json', import.meta.url);
const C = JSON.parse(readFileSync(file));
const PH = { b: 'B', t: 'T', v: 'V', f: 'F', n: 'N', 'θ': 'TH', 'ð': 'DH', 'ʃ': 'SH', r: 'R', l: 'L' };
// Từ chức năng thường đọc lướt, máy hay nghe sai → không bắt buộc (trừ âm /ð/, vốn nằm ở nhóm từ này).
const WEAK = new Set("the a an and to of in on at it it's is was for from with that this than then i i'll i'd i've i'm we my you us our or as not".split(' '));
const phones = w => { const p = D[w]; if (!p) throw new Error('Không có trong từ điển: ' + w); return p.replace(/\d/g, '').split(' '); };
const VOWEL = /^[AEIOU]/;
const has = (w, id) => phones(w).some((p, i, a) => p === PH[id] && (id !== 'r' || VOWEL.test(a[i + 1] || '')));
const used = new Set();
for (const [id, c] of Object.entries(C)) {
  if (!PH[id]) throw new Error('Chưa khai báo ARPABET cho âm ' + id);
  c.words.forEach(w => used.add(norm(w[0])));
  c.sents = c.sents.map(([en, vi]) => {
    const ws = [...new Set(en.split(/\s+/).map(norm))];
    ws.forEach(w => used.add(w));
    const all = ws.filter(w => has(w, id));
    const strong = all.filter(w => (id === 'ð' ? w !== 'the' : !WEAK.has(w)));
    return [en, vi, strong.length ? strong : all];
  });
}
const line = v => JSON.stringify(v).replace(/,"/g, ', "').replace(/\],\[/g, '], [');
writeFileSync(file, '{\n' + Object.entries(C).map(([id, c]) => `  ${JSON.stringify(id)}: {\n    "eg": ${JSON.stringify(c.eg)},\n` +
  ['pairs', 'words', 'sents'].map(k => `    "${k}": [\n${c[k].map(x => '      ' + line(x)).join(',\n')}\n    ]`).join(',\n') + '\n  }').join(',\n') + '\n}\n');
const by = {};
for (const [w, p] of Object.entries(D)) if (/^[a-z']+$/.test(w)) (by[p] ||= []).push(w);
const homo = {};
for (const w of [...used].sort()) { const g = (by[D[w]] || []).filter(x => x !== w); if (g.length) homo[w] = g; }
writeFileSync(new URL('homophones.json', import.meta.url), JSON.stringify(homo).replace(/\],/g, '],\n') + '\n');
