// Gộp tiến độ của hai máy. Kết quả không phụ thuộc thứ tự gộp, gộp lại nhiều lần vẫn như cũ.
export const blank = () => ({ t: 0, resetAt: 0, sounds: {}, history: [], saved: [], removed: {}, rounds: 0, seen: {}, day: { d: '', n: 0 }, talk: { d: '', n: 0, items: [], cur: '', noAI: false }, dlg: { done: {}, d: '', ids: [] }, days: [] });

/** JSON với khoá đã sắp xếp, để so sánh hai bản. */
export const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));
const dayNum = d => { const [y, m, n] = String(d || '0-0-0').split('-').map(Number); return y * 10000 + m * 100 + n; };
const keys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

/** Âm nào mới hơn; bằng nhau thì lấy bản có nhiều lượt hơn, rồi theo một thứ tự cố định. */
const newer = (s, r) => ((s.t || 0) - (r.t || 0) || s.h.length - r.h.length || (stable(s) > stable(r) ? 1 : -1)) > 0;

export function merge(x, y) {
  x = { ...blank(), ...x }; y = { ...blank(), ...y };
  // a = bản cũ hơn, b = bản mới hơn
  const [a, b] = x.t !== y.t ? (x.t < y.t ? [x, y] : [y, x]) : (stable(x) < stable(y) ? [x, y] : [y, x]);
  const out = blank();
  out.t = b.t;
  out.resetAt = Math.max(a.resetAt, b.resetAt);

  for (const id of keys(a.sounds, b.sounds)) {
    const s = a.sounds[id], r = b.sounds[id];
    const best = !s ? r : !r ? s : newer(s, r) ? s : r;
    if ((best.t || 0) >= out.resetAt) out.sounds[id] = best;
  }
  const hist = new Map([...a.history, ...b.history].filter(p => p.t >= out.resetAt).map(p => [p.t, p]));
  out.history = [...hist.values()].sort((p, q) => p.t - q.t).slice(-30);
  out.rounds = a.resetAt === b.resetAt ? Math.max(a.rounds, b.rounds) : (a.resetAt > b.resetAt ? a : b).rounds;

  for (const k of keys(a.removed, b.removed)) out.removed[k] = Math.max(a.removed[k] || 0, b.removed[k] || 0);
  const saved = new Map();
  for (const s of [...a.saved, ...b.saved]) if ((s.t || 0) >= (out.removed[s.en] || 0) && !((saved.get(s.en)?.t || 0) > (s.t || 0))) saved.set(s.en, s);
  out.saved = [...saved.values()].sort((p, q) => (p.t || 0) - (q.t || 0) || (p.en < q.en ? -1 : 1));

  for (const k of keys(a.seen, b.seen)) {
    let o = a.seen[k] || [], n = b.seen[k] || [];
    if (a.t === b.t && o.length > n.length) [o, n] = [n, o]; // cùng mốc: bản dài hơn là bản đã gộp
    out.seen[k] = [...o.filter(v => !n.includes(v)), ...n].slice(-200);
  }

  const da = dayNum(a.day.d), db = dayNum(b.day.d);
  out.day = da === db ? { d: b.day.d, n: Math.max(a.day.n, b.day.n) } : { ...(da > db ? a : b).day };
  const ta = dayNum(a.talk.d), tb = dayNum(b.talk.d);
  if (ta === tb) {
    const items = [...a.talk.items, ...b.talk.items.filter(i => !a.talk.items.some(j => j.q === i.q))];
    out.talk = { ...out.talk, d: b.talk.d, items, n: Math.max(a.talk.n, b.talk.n, items.length) };
  } else { const m = (ta > tb ? a : b).talk; out.talk = { ...out.talk, d: m.d, items: m.items, n: m.n }; }
  const [ca, cb] = [a, b].map(v => (out.talk.items.some(i => i.q === v.talk.cur) ? '' : v.talk.cur)); // câu đã trả lời thì bỏ
  out.talk.cur = a.t !== b.t ? cb : !ca || !cb ? '' : ca > cb ? ca : cb;
  out.days = [...new Set([...a.days, ...b.days])].sort().slice(-800); // các ngày có luyện, dùng để tính chuỗi ngày
  // Hội thoại: lần luyện mới nhất của mỗi bài; danh sách bài trong ngày thì gộp nếu cùng ngày
  for (const id of keys(a.dlg.done, b.dlg.done)) {
    const p = a.dlg.done[id], q = b.dlg.done[id];
    const best = !p ? q : !q ? p : p.t !== q.t ? (p.t > q.t ? p : q) : (stable(p) > stable(q) ? p : q);
    if (best.t >= out.resetAt) out.dlg.done[id] = best;
  }
  const ga = dayNum(a.dlg.d), gb = dayNum(b.dlg.d);
  out.dlg.d = (ga > gb ? a : b).dlg.d;
  out.dlg.ids = ga === gb ? [...new Set([...a.dlg.ids, ...b.dlg.ids])].sort() : [...(ga > gb ? a : b).dlg.ids];
  return out;
}
