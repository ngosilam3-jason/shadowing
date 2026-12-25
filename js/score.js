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

/** Safari có thể viết liền hoặc tách từ khác câu mẫu (anytime / any time) → ghép, tách lại theo câu mẫu. */
function refit(H, T) {
  const has = new Set(T), pair = {};
  for (let i = 1; i < T.length; i++) pair[T[i - 1] + T[i]] = [T[i - 1], T[i]];
  const out = [];
  for (let j = 0; j < H.length; j++) {
    const two = H[j] + (H[j + 1] || '');
    if (H[j + 1] && has.has(two) && !has.has(H[j])) { out.push(two); j++; }
    else if (!has.has(H[j]) && pair[H[j]]) out.push(...pair[H[j]]);
    else out.push(H[j]);
  }
  return out;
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
    const H = refit(tokens(a.text), T), hits = lcsHits(T, H);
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

// Từ chức năng, từ cảm thán và tên người: Safari hay nuốt hoặc viết khác, nên chỉ tính vào tỉ lệ chung.
const LIGHT = new Set(`a an the i you he she it we they me him her us them my your his its our their this that these those there here
  is are was were am be been being do does did have has had will would can could should may might must of to in on at for with from by about as and or but so if than then
  im youre hes shes its were theyre ive youve weve theyve id youd wed ill youll shell well theyll thats theres whats lets isnt arent wasnt werent dont doesnt didnt havent hasnt hadnt wont wouldnt cant couldnt shouldnt
  not no yes yeah yep oh okay ok wow hey hi ha hmm um uh gosh just really very too
  jason chris emma jamie jordan pat robin sam alex casey taylor morgan lucky`.split(/\s+/));

/**
 * Chấm một lượt thoại (không gắn với âm nào). Mọi từ mang nghĩa phải đúng; lượt dài (từ 7 từ mang nghĩa) được sai 1.
 * reached = vị trí từ cuối cùng nghe được, để biết người nói đã đọc tới đâu.
 */
export function scoreLine(target, alts) {
  const raw = String(target).split(/\s+/).filter(Boolean);
  const heavy = raw.filter((w, i) => {
    const n = flat(norm(w)), name = /^[A-Z]/.test(w) && !/^I\b/.test(w) && i > 0 && !/[.?!]$/.test(raw[i - 1]);
    return n && !LIGHT.has(n) && !name;
  });
  const s = scoreSentence(target, alts, heavy, 0);
  const ok = s.ratio >= (s.words.length <= 5 ? 0.75 : 0.8) && s.missed.length <= (heavy.length >= 7 ? 1 : 0);
  return { ...s, ok, missed: s.missed.length ? s.missed : s.words.filter(w => !w.hit), reached: s.words.reduce((m, w, i) => (w.hit ? i : m), -1) };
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
