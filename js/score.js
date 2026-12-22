// Chấm điểm dựa trên kết quả nhận dạng giọng nói. Toàn bộ là hàm thuần, test được bằng node.
// Khi nâng cấp lên engine chấm từng âm (vd Azure), chỉ cần thay phần gọi trong round.js.

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

export function norm(s) {
  return String(s ?? '').toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\d+/g, m => NUM[+m] ?? m)
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const flat = w => w.replace(/'/g, '');
const tokens = s => norm(s).split(' ').filter(Boolean).map(flat);

/** alts: [{text, conf}] từ nhận dạng. Đúng nếu BẤT KỲ cách nghe nào chứa từ mục tiêu. */
export function matchWord(target, alts, confuser) {
  const t = flat(norm(target));
  const heard = alts.map(a => tokens(a.text));
  const top = alts[0] ? norm(alts[0].text) : '';
  if (heard.some(ws => ws.includes(t))) return { ok: true, heard: top || t, confused: null };
  let confused = null;
  if (confuser) {
    const c = flat(norm(confuser));
    if (heard.some(ws => ws.includes(c))) confused = confuser;
  }
  return { ok: false, heard: top, confused };
}

function lcsHits(T, H) {
  const n = T.length, m = H.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = T[i] === H[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hits = new Array(n).fill(false);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (T[i] === H[j]) { hits[i] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return hits;
}

/** Chấm câu: so từng từ theo thứ tự (LCS). Trả về từng từ đúng/sai để tô màu. */
export function scoreSentence(target, alts, threshold = 0.8) {
  const pieces = String(target).split(/\s+/).filter(Boolean)
    .map(raw => ({ raw, n: flat(norm(raw)).replace(/ /g, '') })).filter(p => p.n);
  const T = pieces.map(p => p.n);
  let best = null;
  for (const a of alts) {
    const hits = lcsHits(T, tokens(a.text));
    const n = hits.filter(Boolean).length;
    if (!best || n > best.n) best = { n, hits, heard: norm(a.text) };
  }
  if (!best) best = { n: 0, hits: T.map(() => false), heard: '' };
  const ratio = T.length ? best.n / T.length : 0;
  return {
    ok: ratio >= threshold, ratio, heard: best.heard,
    words: pieces.map((p, i) => ({ w: p.raw, hit: best.hits[i] })),
  };
}

/* ---------- mức độ từng âm và điểm tổng ---------- */
export const accuracy = h => (h && h.length ? h.reduce((a, b) => a + b, 0) / h.length : null);
export function levelOf(h) {
  if (!h || h.length < 2) return 'none';
  const a = accuracy(h);
  return a >= 0.8 ? 'clear' : a >= 0.5 ? 'almost' : 'weak';
}
export function overallScore(sounds) {
  const accs = Object.values(sounds || {}).filter(s => levelOf(s.h) !== 'none').map(s => accuracy(s.h));
  return accs.length ? Math.round(100 * accs.reduce((a, b) => a + b, 0) / accs.length) : null;
}
export function scoreLabel(s) {
  if (s == null) return 'No score yet. Complete a round.';
  if (s >= 85) return 'Easy to understand';
  if (s >= 70) return 'Mostly clear';
  if (s >= 50) return 'Understandable';
  return 'Needs practice';
}
