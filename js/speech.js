// Nhận dạng giọng nói (nghe bạn nói) và giọng đọc mẫu (TTS) của iPhone/Safari.
// Quy tắc rút ra từ lần thử trên iPhone: mỗi lúc chỉ MỘT phiên mic; dùng cả kết quả tạm khi không có kết quả cuối.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const asrSupported = !!SR;

const LOGKEY = 'pronounce.log';
let logBuf = [];
try { logBuf = JSON.parse(localStorage.getItem(LOGKEY) || '[]'); } catch (e) { logBuf = []; }
export const dbg = m => {
  logBuf.push(new Date().toTimeString().slice(0, 8) + ' ' + m);
  if (logBuf.length > 150) logBuf.shift();
  try { localStorage.setItem(LOGKEY, JSON.stringify(logBuf)); } catch (e) { /* bỏ qua */ }
};
export const getLog = () => logBuf.join('\n');

let cur = null;

// Lỗi Safari iOS 26/27 (WebKit bug 321436): sau khi một phiên nghe bị cắt bằng stop()/abort(), hoặc sau khi phát
// âm thanh, các phiên sau mở được micro nhưng không nhận tiếng nào; tải lại trang không hết, phải tắt hẳn Safari.
// Cách tránh được báo là chạy: đọc mẫu bằng speechSynthesis, start() ngay khi đọc xong, để phiên nghe tự kết thúc,
// KHÔNG đụng tới navigator.audioSession, chỉ abort() khi người dùng thoát hẳn lượt luyện.
let silent = 0; // số lần liên tiếp micro mở mà không có tiếng nào
export function cancelListen() {
  if (cur) { cur._cancelled = true; try { cur.abort(); } catch (e) { /* bỏ qua */ } }
}

/** Trả về {status, alts, error}. status: ok | nospeech | deaf | denied | micbusy | unsupported | cancelled | error */
export async function listen({ maxMs = 12000, onState = () => {} } = {}) {
  cancelListen();
  return new Promise(resolve => {
    if (!SR) return resolve({ status: 'unsupported', alts: [] });
    const r = new SR();
    cur = r;
    const t0 = Date.now(), ev = [];
    const mark = n => ev.push(`${n} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    r.lang = 'en-US'; r.interimResults = true; r.maxAlternatives = 5; r.continuous = false;
    let alts = [], done = false, heardSpeech = false, timer;
    const finish = (status, error) => {
      if (done) return; done = true; clearTimeout(timer);
      if (cur === r) cur = null;
      if (status === 'ok' || heardSpeech) silent = 0;
      else if (status === 'nospeech' && ++silent >= 2) status = 'deaf';
      dbg(`ASR ${status}${error ? ' (' + error + ')' : ''}: ` + alts.map(a => `${a.text} ${Math.round((a.conf || 0) * 100)}%`).join(' | ') + ` [${ev.join(', ')}, end ${((Date.now() - t0) / 1000).toFixed(1)}s]`);
      resolve({ status, alts, error });
    };
    r.onaudiostart = () => { mark('audio'); onState('listening'); };
    r.onspeechstart = () => { heardSpeech = true; mark('speech'); onState('hearing'); };
    r.onresult = e => {
      const res = e.results[e.results.length - 1];
      alts = [...res].map(a => ({ text: a.transcript, conf: a.confidence }));
    };
    r.onerror = e => {
      if (r._cancelled) return finish('cancelled');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') return finish('denied', e.error);
      if (alts.length) return finish('ok');
      if (e.error === 'no-speech' || (e.error === 'aborted' && /no speech/i.test(e.message || ''))) return finish('nospeech');
      if (e.error === 'audio-capture') return finish('micbusy', e.message);
      finish('error', `${e.error}${e.message ? ': ' + e.message : ''}`);
    };
    r.onend = () => {
      if (r._cancelled) return finish('cancelled');
      finish(alts.length ? 'ok' : 'nospeech');
    };
    // Chỉ dừng cưỡng bức khi quá lâu; nếu sau đó vẫn không có sự kiện end thì tự kết thúc để giao diện không treo.
    timer = setTimeout(() => {
      try { r.stop(); } catch (e) { /* bỏ qua */ }
      setTimeout(() => finish(alts.length ? 'ok' : 'nospeech', 'timeout'), 1500);
    }, maxMs);
    try { r.start(); onState('starting'); } catch (e) { finish('error', e.message); }
  });
}

/* ---------- giọng đọc mẫu ---------- */
let voice = null;
function pickVoice() {
  const synth = window.speechSynthesis;
  if (!synth) return null;
  const vs = synth.getVoices().filter(v => /^en[-_]US/i.test(v.lang));
  if (!vs.length) return null;
  const score = v => (/premium|enhanced/i.test(v.name) ? 10 : 0) + (/ava|samantha|allison|zoe|nicky/i.test(v.name) ? 5 : 0) + (v.localService ? 1 : 0);
  return vs.slice().sort((a, b) => score(b) - score(a))[0];
}
if (window.speechSynthesis) {
  voice = pickVoice();
  window.speechSynthesis.addEventListener?.('voiceschanged', () => { voice = pickVoice(); });
}

let speakId = 0, ttsLogged = false;
let live = null; // giữ tham chiếu: Safari có thể bỏ dở câu đọc nếu utterance bị dọn khỏi bộ nhớ

function speakOnce(text, rate, v) {
  return new Promise(res => {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) synth.cancel();
    if (synth.paused) synth.resume(); // có thể bị treo ở trạng thái pause sau khi chuyển app
    const u = live = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate;
    if (v) u.voice = v;
    const t0 = Date.now();
    let started = false, done = false;
    const finish = why => {
      if (done) return; done = true; clearTimeout(noStart); clearTimeout(guard);
      res({ started, why, ms: Date.now() - t0 });
    };
    const noStart = setTimeout(() => { if (!started) finish('no start'); }, 3000);
    const guard = setTimeout(() => finish('timeout'), 15000);
    u.onstart = () => { started = true; };
    u.onend = () => finish('end');
    u.onerror = e => finish(e.error || 'error');
    synth.speak(u);
  });
}

/** Đọc mẫu. Trả về false nếu giọng máy không phát được (đã thử lại bằng giọng mặc định). */
export async function speak(text, rate = 0.9) {
  if (!window.speechSynthesis) return false;
  const id = ++speakId;
  if (!voice) voice = pickVoice();
  for (const v of [voice, null]) {
    const r = await speakOnce(text, rate, v);
    if (id !== speakId) return true; // đã bị dừng hoặc thay bằng lần đọc khác
    const ok = r.started && (r.why === 'end' || r.why === 'timeout');
    if (!ok || !ttsLogged) dbg(`TTS "${text}" ${ok ? 'ok' : 'FAILED'} (${r.why}, ${(r.ms / 1000).toFixed(1)}s, voice ${v ? v.name : 'default'})`);
    if (ok) { ttsLogged = true; return true; }
    try { window.speechSynthesis.cancel(); } catch (e) { /* bỏ qua */ }
    await new Promise(res => setTimeout(res, 150));
    if (id !== speakId) return true;
  }
  return false;
}
export function stopSpeak() {
  speakId++;
  try { const s = window.speechSynthesis; if (s?.speaking || s?.pending) s.cancel(); } catch (e) { /* bỏ qua */ }
}
