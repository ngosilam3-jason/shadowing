// Tiến độ lưu trong localStorage của trình duyệt. Nếu người dùng đăng nhập, sync.js gộp với bản trên tài khoản.
import { blank, merge, stable } from './merge.js';
const KEY = 'pronounce.v1';
let data = blank();
/** Ngày theo giờ trên máy, dạng 2026-12-05 (xếp theo chữ cái cũng là theo thời gian). */
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Bổ sung các ngày có luyện suy ra được từ dữ liệu cũ (trước khi app ghi riêng danh sách ngày). */
function withDays(d) {
  const pad = s => s.split('-').map(x => x.padStart(2, '0')).join('-');
  const old = [...d.history.map(x => iso(new Date(x.t))), ...Object.values(d.dlg.done).map(x => iso(new Date(x.t))),
    ...[[d.day.d, d.day.n], [d.talk.d, d.talk.n], [d.dlg.d, d.dlg.ids.length]].filter(([day, n]) => day && n).map(([day]) => pad(day))];
  return { ...d, days: [...new Set([...d.days, ...old])].sort() };
}
try { data = withDays({ ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }); } catch (e) { /* dữ liệu hỏng → bắt đầu lại */ }
let onSave = () => {};
const write = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* bỏ qua */ } };
const save = () => { data.t = Date.now(); write(); onSave(); };
/** Bản để gửi đi: noAI là lựa chọn riêng của từng máy nên không đồng bộ. */
const shared = () => ({ ...data, talk: { ...data.talk, noAI: false } });

/** Số round tối đa mỗi ngày (ngày tính theo giờ trên máy). */
export const DAILY_ROUNDS = 3;
/** Số câu hỏi Quick Talk mỗi ngày. */
export const DAILY_TALKS = 2;
/** Số hội thoại mỗi ngày. Luyện lại bài đã làm trong ngày thì không tính thêm. */
export const DAILY_DIALOGUES = 2;
const markDay = () => { const d = iso(); if (!data.days.includes(d)) data.days = [...data.days, d].sort(); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

export const store = {
  onSave(fn) { onSave = fn; },
  snapshot: shared,
  /** Gộp bản trên mạng vào máy; trả về true nếu dữ liệu trên máy thay đổi. */
  absorb(remote) { return this.replace(merge(shared(), remote)); },
  replace(next) {
    if (stable(next) === stable(shared())) return false;
    data = withDays({ ...blank(), ...next, talk: { ...blank().talk, ...next.talk, noAI: data.talk.noAI } });
    write();
    return true;
  },
  /** Chuỗi ngày luyện liên tiếp. Hôm nay chưa luyện thì chuỗi tính tới hôm qua vẫn còn, tới hết ngày mới mất. */
  streak() {
    const has = new Set(data.days), d = new Date(), today = has.has(iso(d));
    d.setHours(12, 0, 0, 0); // tránh lệch khi đổi giờ mùa hè
    if (!today) d.setDate(d.getDate() - 1);
    let n = 0;
    for (; has.has(iso(d)); d.setDate(d.getDate() - 1)) n++;
    return { n, today };
  },
  roundsToday: () => (data.day.d === today() ? data.day.n : 0),
  dayDone() { return this.roundsToday() >= DAILY_ROUNDS; },
  /** Chỉ gọi khi hoàn thành cả round; round bỏ dở không tính. */
  finishRound() { data.day = { d: today(), n: this.roundsToday() + 1 }; markDay(); save(); return data.day.n; },
  talksToday: () => (data.talk.d === today() ? data.talk.n : 0),
  talkDone() { return this.talksToday() >= DAILY_TALKS; },
  talkItems: () => (data.talk.d === today() ? data.talk.items : []),
  talkCurrent: () => data.talk.cur,
  setTalkCurrent(q) { data.talk.cur = q; save(); },
  skipAI() { data.talk.noAI = true; save(); },
  aiSkipped: () => data.talk.noAI,
  finishTalk(item) {
    data.talk = { ...data.talk, d: today(), n: this.talksToday() + 1, items: [...this.talkItems(), item], cur: '' };
    markDay(); save();
  },
  dialoguesToday: () => (data.dlg.d === today() ? data.dlg.ids : []),
  dialoguesDone() { return this.dialoguesToday().length >= DAILY_DIALOGUES; },
  canStartDialogue(id) { return !this.dialoguesDone() || this.dialoguesToday().includes(id); },
  dialogueResult: id => data.dlg.done[id],
  finishDialogue(id, ok, n) {
    data.dlg = { done: { ...data.dlg.done, [id]: { t: Date.now(), ok, n } }, d: today(), ids: [...new Set([...this.dialoguesToday(), id])] };
    markDay(); save();
  },
  sounds: () => data.sounds,
  history: () => data.history,
  /** kind: 'word' | 'echo'. miss = câu gần nhất của âm này bị sai → ưu tiên ở lượt sau. */
  record(id, ok, kind) {
    const s = data.sounds[id] || (data.sounds[id] = { h: [] });
    s.h.push(ok ? 1 : 0);
    s.h = s.h.slice(-10);
    s.t = Date.now();
    if (kind === 'echo') s.miss = !ok;
    save();
  },
  /** Thứ tự luyện gần nhất của từng mục: -1 = chưa luyện, số lớn = mới luyện. */
  lastSeen: (id, kind, key) => (data.seen[id + ':' + kind] || []).indexOf(key),
  markSeen(id, kind, key) {
    const k = id + ':' + kind;
    data.seen[k] = [...(data.seen[k] || []).filter(x => x !== key), key].slice(-200);
    save();
  },
  pushScore(score) {
    if (score == null) return;
    data.history.push({ t: Date.now(), s: score });
    data.history = data.history.slice(-30);
    data.rounds++;
    save();
  },
  isSaved: en => data.saved.some(x => x.en === en),
  toggleSaved(line) {
    const i = data.saved.findIndex(x => x.en === line.en);
    if (i >= 0) { data.saved.splice(i, 1); data.removed[line.en] = Date.now(); } else data.saved.push({ ...line, t: Date.now() });
    save();
    return i < 0;
  },
  reset() { data = { ...blank(), resetAt: Date.now(), saved: data.saved, removed: data.removed, seen: data.seen, day: data.day, talk: data.talk, dlg: { ...data.dlg, done: {} }, days: data.days }; save(); } // giữ câu đã lưu, lịch sử chống lặp và chuỗi ngày
};
