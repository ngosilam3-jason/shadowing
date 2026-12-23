// Chấm điểm dựa trên kết quả nhận dạng giọng nói. Toàn bộ là hàm thuần, test được bằng node.
// Khi nâng cấp lên engine chấm từng âm (vd Azure), chỉ cần thay phần gọi trong round.js.

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 35 → "thirty five", 1000 → "a thousand" (iPhone hay viết số bằng chữ số). */
function numWords(n) {
  if (n <= 20) return NUM[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + NUM[n % 10] : '');
  const [d, w] = n < 1000 ? [100, 'hundred'] : [1000, 'thousand'];
  if (n >= 1e6) return String(n);
  const k = Math.floor(n / d);
  return (k === 1 ? 'a' : numWords(k)) + ' ' + w + (n % d ? ' ' + numWords(n % d) : '');
}

export function norm(s) {
  return String(s ?? '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // café → cafe
    .replace(/[’‘`]/g, "'")
    .replace(/(\d),(?=\d{3})/g, '$1').replace(/(\d+):00/g, "$1 o'clock")
    .replace(/\d+/g, m => ` ${numWords(+m)} `)
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const flat = w => w.replace(/'/g, '');
// Từ đồng âm (no/know, right/write): nghe giống hệt nhau nên tính là đúng.
let homo = {};
export function setHomophones(map) {
  homo = Object.fromEntries(Object.entries(map).map(([w, l]) => [flat(w), new Set(l.map(flat))]));
}
const same = (target, heard) => target === heard || !!homo[target]?.has(heard);
const tokens = s => norm(s).split(' ').filter(Boolean).map(flat);

/**
 * Chấm từ đơn. alts: [{text, conf}].
 * Đạt khi từ mục tiêu là kết quả đầu tiên, hoặc có độ tin cậy ít nhất NEAR_TOP so với kết quả cao nhất.
 * (vd "tank 58% | thank 2%" → không đạt; "learn 16% | loan 16%" → đạt)
 */
const NEAR_TOP = 0.6;
export function matchWord(target, alts) {
  const t = flat(norm(target));
  const hit = a => tokens(a.text).some(w => same(t, w));
  const max = Math.max(0, ...alts.map(a => a.conf || 0));
  const ok = alts.some((a, i) => hit(a) && (i === 0 || (a.conf || 0) >= NEAR_TOP * max));
  const other = alts.find(a => !hit(a));
  return { ok, heard: ok ? t : other ? norm(other.text) : '' };
}

function lcsHits(T, H) {
  const n = T.length, m = H.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = same(T[i], H[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hits = new Array(n).fill(-1);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (same(T[i], H[j])) { hits[i] = j; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return hits;
}

/** Với mỗi từ sai, lấy phần máy nghe được ở cùng vị trí ("thought" → "talked to"). '' = không nghe thấy. */
function heardInstead(hits, H) {
  const out = hits.map(() => null);
  for (let i = 0; i < hits.length;) {
    if (hits[i] >= 0) { i++; continue; }
    let e = i; while (e < hits.length && hits[e] < 0) e++;
    const gap = H.slice(i ? hits[i - 1] + 1 : 0, e < hits.length ? hits[e] : H.length);
    for (let k = i; k < e; k++) out[k] = gap.length === e - i ? gap[k - i] : gap.join(' ');
    i = e;
  }
  return out;
}

/**
 * Chấm câu: so từng từ theo thứ tự (LCS).
 * focus: các từ chứa âm đang luyện. soundOk = mọi từ focus đều đúng (dùng để tính điểm cho âm).
 * ok = soundOk VÀ cả câu đúng ít nhất `threshold`.
 */
export function scoreSentence(target, alts, focus = [], threshold = 0.8) {
  const F = new Set(focus.map(w => flat(norm(w))));
  const pieces = String(target).split(/\s+/).filter(Boolean)
    .map(raw => ({ raw, n: flat(norm(raw)).replace(/ /g, '') })).filter(p => p.n);
  const T = pieces.map(p => p.n);
  let best = null;
  alts.forEach((a, option) => {
    const H = tokens(a.text), hits = lcsHits(T, H);
    const n = hits.filter(x => x >= 0).length;
    const f = hits.filter((x, i) => x >= 0 && F.has(T[i])).length;
    if (!best || f > best.f || (f === best.f && n > best.n)) best = { n, f, hits, H, option, heard: norm(a.text) };
  });
  if (!best) best = { n: 0, hits: T.map(() => -1), H: [], option: -1, heard: '' };
  const instead = heardInstead(best.hits, best.H);
  const words = pieces.map((p, i) => ({ w: p.raw, n: p.n, hit: best.hits[i] >= 0, focus: F.has(p.n), heard: instead[i] }));
  const ratio = T.length ? best.n / T.length : 0;
  const missed = words.filter(w => w.focus && !w.hit);
  const soundOk = best.n > 0 && !missed.length;
  return { ok: soundOk && ratio >= threshold, soundOk, ratio, heard: best.heard, option: best.option, words, missed };
}

/* ---------- mức độ từng âm và điểm tổng ---------- */
export const accuracy = h => (h && h.length ? h.reduce((a, b) => a + b, 0) / h.length : null);
export const MIN_CLEAR = 5; // cần ít nhất 5 lần đo mới được xếp "Clear"
export function levelOf(h) {
  if (!h || h.length < 2) return 'none';
  const a = accuracy(h);
  return a >= 0.8 ? (h.length >= MIN_CLEAR ? 'clear' : 'almost') : a >= 0.5 ? 'almost' : 'weak';
}
/** Thứ tự nên luyện (nhỏ = trước): sai trong câu gần nhất → còn yếu → chưa đo → đúng nhưng ít lần đo → đã rõ. */
export function priority(s) {
  const a = accuracy(s?.h);
  if (s?.miss) return a - 1;
  if (a != null && a < 0.8) return a;
  return { none: 1, almost: 2, clear: 3 }[levelOf(s?.h)];
}
/** Điểm một âm: khi chưa đủ 5 lần đo, các lần còn thiếu tính 50% để điểm không vọt lên 100 quá sớm. */
const soundScore = h => {
  const pad = Math.max(0, MIN_CLEAR - h.length);
  return (h.reduce((a, b) => a + b, 0) + pad * 0.5) / (h.length + pad);
};
export function overallScore(sounds) {
  const l = Object.values(sounds || {}).filter(s => levelOf(s.h) !== 'none').map(s => soundScore(s.h));
  return l.length ? Math.round(100 * l.reduce((a, b) => a + b, 0) / l.length) : null;
}
export function scoreLabel(s) {
  if (s == null) return 'No score yet. Complete a round.';
  if (s >= 85) return 'Easy to understand';
  if (s >= 70) return 'Mostly clear';
  if (s >= 50) return 'Understandable';
  return 'Needs practice';
}
