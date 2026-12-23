// Tiến độ lưu trong localStorage của trình duyệt (không gửi đi đâu).
const KEY = 'pronounce.v1';
const blank = () => ({ sounds: {}, history: [], saved: [], rounds: 0, seen: {} });
let data = blank();
try { data = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* dữ liệu hỏng → bắt đầu lại */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* bỏ qua */ } };

export const store = {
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
  reset() { data = { ...blank(), saved: data.saved, seen: data.seen }; save(); } // giữ câu đã lưu và lịch sử chống lặp,
};
