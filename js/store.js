// Tiến độ lưu trong localStorage của trình duyệt (không gửi đi đâu).
const KEY = 'pronounce.v1';
const blank = () => ({ sounds: {}, history: [], saved: [], rounds: 0, seen: {}, day: { d: '', n: 0 }, talk: { d: '', n: 0, items: [], cur: '', noAI: false } });
let data = blank();
try { data = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* dữ liệu hỏng → bắt đầu lại */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* bỏ qua */ } };

/** Số round tối đa mỗi ngày (ngày tính theo giờ trên máy). */
export const DAILY_ROUNDS = 3;
/** Số câu hỏi Quick Talk mỗi ngày. */
export const DAILY_TALKS = 3;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

export const store = {
  roundsToday: () => (data.day.d === today() ? data.day.n : 0),
  dayDone() { return this.roundsToday() >= DAILY_ROUNDS; },
  /** Chỉ gọi khi hoàn thành cả round; round bỏ dở không tính. */
  finishRound() { data.day = { d: today(), n: this.roundsToday() + 1 }; save(); return data.day.n; },
  talksToday: () => (data.talk.d === today() ? data.talk.n : 0),
  talkDone() { return this.talksToday() >= DAILY_TALKS; },
  talkItems: () => (data.talk.d === today() ? data.talk.items : []),
  talkCurrent: () => data.talk.cur,
  setTalkCurrent(q) { data.talk.cur = q; save(); },
  skipAI() { data.talk.noAI = true; save(); },
  aiSkipped: () => data.talk.noAI,
  finishTalk(item) {
    data.talk = { ...data.talk, d: today(), n: this.talksToday() + 1, items: [...this.talkItems(), item], cur: '' };
    save();
  },
  sounds: () => data.sounds,
  history: () => data.history,
  /** kind: 'word' | 'echo'. miss = câu gần nhất của âm này bị sai → ưu tiên ở lượt sau. */
  record(id, ok, kind) {
    const s = data.sounds[id] || (data.sounds[id] = { h: [] });
    s.h.push(ok ? 1 : 0);
    s.h = s.h.slice(-10);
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
    if (i >= 0) data.saved.splice(i, 1); else data.saved.push({ ...line, t: Date.now() });
    save();
    return i < 0;
  },
  reset() { data = { ...blank(), saved: data.saved, seen: data.seen, day: data.day, talk: data.talk }; save(); } // giữ câu đã lưu và lịch sử chống lặp,
};
