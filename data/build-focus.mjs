// Đánh dấu trong mỗi câu những từ chứa âm đang luyện (phần tử thứ 3) và tạo danh sách từ đồng âm.
// Chạy lại khi thêm nội dung:
//   npm i --prefix /tmp/cmu cmu-pronouncing-dictionary && node data/build-focus.mjs /tmp/cmu/node_modules/cmu-pronouncing-dictionary/index.js
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { norm } from '../js/score.js';
const { dictionary: D } = await import(pathToFileURL(process.argv[2]));
const file = new URL('content.json', import.meta.url);
const C = JSON.parse(readFileSync(file));
const PH = { b: 'B', t: 'T', v: 'V', f: 'F', n: 'N', 'θ': 'TH', 'ð': 'DH', 'ʃ': 'SH', r: 'R', l: 'L',
  'ɪ': 'IH', i: 'IY', 'ɛ': 'EH', 'æ': 'AE', 'ʊ': 'UH', u: 'UW', s: 'S', z: 'Z', 'tʃ': 'CH', 'dʒ': 'JH', p: 'P', k: 'K',
  'ʌ': 'AH', 'ə': 'AH0', 'ɑ': 'AA', 'ɔ': 'AO', 'ɝ': 'ER', 'ɚ': 'ER0', 'eɪ': 'EY', 'aɪ': 'AY', 'ɔɪ': 'OY', 'aʊ': 'AW', 'oʊ': 'OW',
  j: 'Y', d: 'D', g: 'G', 'ʒ': 'ZH', h: 'HH', m: 'M', 'ŋ': 'NG', w: 'W' }; // số 0 = chỉ tính khi không có trọng âm
// Tên riêng: máy hay nghe thành tên khác → không bắt buộc.
const NAMES = new Set('bob tom tim eve nina fred sharon rachel robert lucy'.split(' '));
// Từ chức năng thường đọc lướt, máy hay nghe sai → không bắt buộc (trừ âm /ð/, vốn nằm ở nhóm từ này).
const WEAK = new Set("the a an and to of in on at it it's is was for from with that this than then i i'll i'd i've i'm we my you us our or as not he she me be are do does you him his her them there their has had can will would did so if when".split(' '));
// CMUdict ghi các từ này là /ɑ/ (vùng nhập cot–caught); bài học dùng /ɔ/ của giọng Mỹ phổ thông.
const AO_WORDS = new Set('coffee bought boss caught cost soft'.split(' '));
const raw = w => { const p = D[w]; if (!p) throw new Error('Không có trong từ điển: ' + w); return (AO_WORDS.has(w) ? p.replace('AA', 'AO') : p).split(' '); };
const phones = w => raw(w).map(p => p.replace(/\d/, ''));
const VOWEL = /^[AEIOU]/;
// Nguyên âm chỉ tính khi có trọng âm (vd /i/ trong "easy" là âm đầu, không phải chữ y cuối).
const has = (w, id) => phones(w).some((p, i, a) => (/0/.test(PH[id]) ? raw(w)[i] === PH[id] : p === PH[id] && !/0/.test(raw(w)[i])) && (id !== 'r' || VOWEL.test(a[i + 1] || '')));
const used = new Set();
for (const [id, c] of Object.entries(C)) {
  if (!PH[id]) throw new Error('Chưa khai báo ARPABET cho âm ' + id);
  for (const w of c.words) if (!has(norm(w[0]), id)) console.warn(`CẢNH BÁO /${id}/: từ "${w[0]}" không có âm này (${D[norm(w[0])]})`);
  for (const [a, b] of c.pairs) {
    const A = phones(norm(a)), B = phones(norm(b)), diff = A.length === B.length ? A.filter((x, i) => x !== B[i]).length : 9;
    if (!has(norm(a), id) || diff !== 1) console.warn(`CẢNH BÁO /${id}/: cặp ${a}–${b} (${A.join(' ')} | ${B.join(' ')})`);
  }
  c.words.forEach(w => used.add(norm(w[0])));
  c.sents = c.sents.map(([en, vi]) => {
    const ws = [...new Set(en.split(/\s+/).map(norm))];
    ws.forEach(w => used.add(w));
    const all = ws.filter(w => has(w, id));
    const strong = all.filter(w => !NAMES.has(w) && (id === 'ð' ? w !== 'the' : !WEAK.has(w)));
    return [en, vi, strong.length ? strong : all];
  });
}
const line = v => JSON.stringify(v).replace(/,"/g, ', "').replace(/\],\[/g, '], [');
writeFileSync(file, '{\n' + Object.entries(C).map(([id, c]) => `  ${JSON.stringify(id)}: {\n    "eg": ${JSON.stringify(c.eg)},\n` +
  ['pairs', 'words', 'sents'].map(k => `    "${k}": [\n${c[k].map(x => '      ' + line(x)).join(',\n')}\n    ]`).join(',\n') + '\n  }').join(',\n') + '\n}\n');
const by = {};
for (const [w, p] of Object.entries(D)) if (/^[a-z']+$/.test(w)) (by[p] ||= []).push(w);
const homo = {};
const EXTRA = { than: ['then'], then: ['than'] }; // đọc lướt gần như giống nhau, máy hay lẫn
for (const w of [...used].sort()) { const g = (by[D[w]] || []).filter(x => x !== w).concat(EXTRA[w] || []); if (g.length) homo[w] = g; }
writeFileSync(new URL('homophones.json', import.meta.url), JSON.stringify(homo).replace(/\],/g, '],\n') + '\n');
