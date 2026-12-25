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

/** Chờ phiên nghe đang chạy tự kết thúc (không cắt ngang, xem ghi chú ở trên). */
async function settle(ms = 6000) {
  const r = cur;
  if (r && !r._cancelled) await Promise.race([r._ended, new Promise(res => setTimeout(res, ms))]);
}

/** quietMs: dừng nếu quá lâu mà chưa nghe thấy gì. Trả về {status, alts, error, text, stuck}. status: ok | nospeech | deaf | denied | micbusy | unsupported | cancelled | error */
export async function listen({ maxMs = 12000, quietMs = 0, onState = () => {}, onText } = {}) {
  cancelListen();
  return new Promise(resolve => {
    if (!SR) return resolve({ status: 'unsupported', alts: [] });
    const r = new SR();
    cur = r;
    r._ended = new Promise(res => { r._end = res; });
    const t0 = Date.now(), ev = [];
    const mark = n => ev.push(`${n} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    r.lang = 'en-US'; r.interimResults = true; r.maxAlternatives = 5; r.continuous = false;
    let alts = [], full = '', done = false, heardSpeech = false, stuck = false, timer, quiet;
    const finish = (status, error) => {
      if (done) return; done = true; clearTimeout(timer); clearTimeout(quiet); r._end();
      if (cur === r) cur = null;
      if (status === 'ok' || heardSpeech) silent = 0;
      else if (status === 'nospeech' && ++silent >= 2) status = 'deaf';
      dbg(`ASR ${status}${error ? ' (' + error + ')' : ''}: ` + alts.map(a => `${a.text} ${Math.round((a.conf || 0) * 100)}%`).join(' | ') + ` [${ev.join(', ')}, end ${((Date.now() - t0) / 1000).toFixed(1)}s]`);
      resolve({ status, alts, error, text: full, stuck });
    };
    r.onaudiostart = () => { mark('audio'); onState('listening'); };
    r.onspeechstart = () => { heardSpeech = true; mark('speech'); onState('hearing'); };
    r.onresult = e => {
      const res = e.results[e.results.length - 1];
      alts = [...res].map(a => ({ text: a.transcript, conf: a.confidence }));
      full = [...e.results].map(x => x[0].transcript.trim()).join(' ');
      onText?.(full);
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
    const force = () => {
      stuck = true;
      try { r.stop(); } catch (e) { /* bỏ qua */ }
      setTimeout(() => finish(alts.length ? 'ok' : 'nospeech', 'timeout'), 1500);
    };
    timer = setTimeout(force, maxMs);
    if (quietMs) quiet = setTimeout(() => { if (!heardSpeech && !alts.length) force(); }, quietMs);
    try { r.start(); onState('starting'); } catch (e) { finish('error', e.message); }
  });
}

/**
 * Nghe tới khi người dùng bấm dừng. Safari tự kết thúc phiên mỗi khi người nói ngừng một chút, nên ở đây nối nhiều phiên:
 * phiên trước tự hết → phát một tiếng rất nhỏ (để tránh lỗi Safari) → mở phiên mới. Không bao giờ cắt ngang một phiên.
 * enough(text, parts): trả về true thì dừng sau phiên vừa xong (parts = các phương án chữ của từng phiên).
 * Trả về {done, stop}; done cho ra {text, parts, status, error, quiet}.
 */
const MAX_EMPTY = 6; // số phiên im lặng liên tiếp trước khi tự dừng, để mic không bật mãi
export function listenLong({ onState = () => {}, onText = () => {}, enough = () => false, maxEmpty = MAX_EMPTY } = {}) {
  let stopped = false, heard = false, text = '', now = '', wake;
  const stopP = new Promise(r => { wake = r; });
  const join = (a, b) => [a, b].filter(Boolean).join(' ');
  const done = (async () => {
    const said = [];
    let empty = 0, parts = 0, last = { status: 'nospeech' };
    while (!stopped && !document.hidden) {
      if (parts++) {
        onState('resume');
        // Im lặng cả một phiên thì nhắc thành tiếng một lần; còn lại chỉ phát tiếng rất nhỏ và nhanh.
        await (empty === 1 ? speak('Go on.', 0.9) : speak('a', 2, 0.01));
        if (stopped || document.hidden) break;
      }
      heard = false; now = '';
      const session = listen({ maxMs: 60000, quietMs: 20000,
        onState: s => { if (s === 'hearing') heard = true; if (!stopped) onState(s); },
        onText: t => { heard = true; now = t; if (!stopped) onText(join(text, t)); } });
      // Bấm dừng khi đang nói dở: chờ Safari trả nốt chữ. Bấm dừng lúc im lặng: xong ngay, phiên này tự hết sau.
      const res = await Promise.race([session, stopP.then(() => (heard ? new Promise(r => setTimeout(r, 5000)) : null))]);
      if (!res) { if (now) { text = join(text, now); said.push([now]); } break; }
      last = res;
      if (res.status === 'ok') { text = join(text, res.text || res.alts[0]?.text || ''); empty = 0; onText(text);
        said.push([...new Set([res.text, ...res.alts.map(a => a.text)].filter(Boolean))]);
        if (enough(text, said)) break;
      }
      else if (res.status === 'nospeech' || res.status === 'deaf') { empty += res.stuck ? 3 : 1; if (empty >= maxEmpty || (text && maxEmpty === 1)) break; }
      else break;
    }
    dbg(`Mic: ${parts} part(s), ${stopped ? 'stopped by user' : 'ended: ' + last.status}`);
    const auto = !stopped && empty >= maxEmpty;
    if (text || !auto) { silent = 0; if (last.status === 'deaf') last.status = 'nospeech'; } // ngừng để nghĩ, không phải mic bị kẹt
    return { text, parts: said, status: last.status, error: last.error, quiet: auto };
  })();
  return { done, stop() { if (stopped) return; stopped = true; if (heard) onState('finishing'); wake(); } };
}

/* ---------- giọng đọc mẫu ---------- */
// Safari chỉ cho dùng các giọng có sẵn trên máy, nên danh sách khác nhau tuỳ iPhone. Không có thông tin nam/nữ → nhận theo tên.
const VOICE_KEY = 'pronounce.voice';
const MALE = ['evan', 'nathan', 'tom', 'alex', 'aaron', 'reed', 'rocko', 'eddy']; // tự nhiên nhất trước
const FEMALE = ['ava', 'zoe', 'allison', 'samantha', 'nicky', 'susan', 'joelle', 'noelle', 'shelley', 'sandy', 'flo'];
const NOVELTY = /^(fred|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox)/i;
const rank = (list, v) => { const i = list.findIndex(n => v.name.toLowerCase().startsWith(n)); return i < 0 ? 99 : i; };
const genderOf = v => (rank(MALE, v) < 99 ? 'male' : rank(FEMALE, v) < 99 ? 'female' : '');
// Cùng một giọng có thể có nhiều bản chất lượng; Safari ghi trong voiceURI (…voice.enhanced…, …voice.compact…).
const tierOf = v => (`${v.voiceURI} ${v.name}`.match(/premium|enhanced|super-compact|compact/i)?.[0] || '').toLowerCase();
const TIER = { premium: [0, 'best quality'], enhanced: [0.2, 'high quality'], '': [0.4, ''], compact: [0.6, 'standard'], 'super-compact': [0.8, 'basic'] };
const quality = v => TIER[tierOf(v)][0];

/** Các giọng Mỹ trên máy: nam trước, rồi nữ, rồi chưa rõ; bỏ các giọng hiệu ứng. */
export function listVoices() {
  const vs = (window.speechSynthesis?.getVoices() || []).filter(v => /^en[-_]US/i.test(v.lang) && !NOVELTY.test(v.name));
  const g = v => ({ male: 0, female: 200, '': 400 }[genderOf(v)] + Math.min(rank(MALE, v), rank(FEMALE, v)) + quality(v));
  const seen = new Set();
  const base = v => v.name.replace(/\s*\(.*$/, '');
  // Chỉ bỏ bản thấp nhất (super-compact) khi có bản khác. Bản thường và nâng cao đều giữ, vì Safari có thể liệt kê bản nâng cao chưa tải về.
  const best = v => tierOf(v) !== 'super-compact' || !vs.some(o => base(o) === base(v) && quality(o) < quality(v));
  const list = vs.filter(best).sort((a, b) => g(a) - g(b)).filter(v => !seen.has(v.voiceURI) && seen.add(v.voiceURI))
    .map(v => ({ uri: v.voiceURI, name: v.name.replace(/\s*\(.*$/, ''), gender: genderOf(v), v }));
  // Trùng tên → ghi thêm chất lượng; vẫn trùng thì đánh số, để không có hai dòng giống hệt nhau.
  const label = (x, extra) => { const t = [x.gender, extra].filter(Boolean).join(', '); return x.name + (t ? ` (${t})` : ''); };
  for (const x of list) x.label = label(x, ['premium', 'enhanced'].includes(tierOf(x.v)) ? 'enhanced' : tierOf(x.v) ? 'standard' : '');
  for (const x of list) { const same = list.filter(y => y.label === x.label); if (same.length > 1) same.forEach((y, i) => { y.label += ` ${i + 1}`; }); }
  return list;
}

let voice = null;
function pickVoice() {
  const list = listVoices();
  let saved = null;
  try { saved = localStorage.getItem(VOICE_KEY); } catch (e) { /* bỏ qua */ }
  return (list.find(x => x.uri === saved) || list[0])?.v || null; // mặc định: giọng nam tốt nhất, không có thì giọng nữ
}
/** Ghi vào nhật ký mọi giọng tiếng Anh mà Safari cung cấp (để biết giọng tải thêm có dùng được không). */
export function logVoices() {
  const en = (window.speechSynthesis?.getVoices() || []).filter(v => /^en/i.test(v.lang));
  dbg(`Voices from Safari (${en.length}): ` + en.map(v => `${v.name} [${v.lang}, ${v.voiceURI.split('.').slice(-4).join('.')}]`).join('; '));
}
export const currentVoice = () => (voice || (voice = pickVoice()))?.voiceURI || '';
export function setVoice(uri) {
  try { localStorage.setItem(VOICE_KEY, uri); } catch (e) { /* bỏ qua */ }
  voice = pickVoice(); ttsLogged = false;
}
let onVoices = () => {};
export const whenVoicesChange = fn => { onVoices = fn; };
if (window.speechSynthesis) {
  voice = pickVoice();
  window.speechSynthesis.addEventListener?.('voiceschanged', () => { voice = pickVoice(); onVoices(); });
}

let ttsLogged = false;
export async function speak(text, rate = 0.9, volume = 1) {
  if (cur && !cur._cancelled) await settle(); // phát tiếng khi mic còn mở sẽ làm hỏng nhận dạng
  return new Promise(res => {
    const synth = window.speechSynthesis;
    if (!synth) return res(false);
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate; u.volume = volume;
    if (!voice) voice = pickVoice();
    if (voice) u.voice = voice;
    let done = false;
    const t0 = Date.now(); let started = false;
    const finish = why => {
      if (done) return; done = true; clearTimeout(guard);
      const ok = started || why === 'canceled' || why === 'interrupted';
      if (!ok || !ttsLogged) dbg(`TTS "${text}" ${ok ? 'ok' : 'FAILED'} (${why}, ${((Date.now() - t0) / 1000).toFixed(1)}s, voice ${voice ? voice.name : 'default'})`);
      if (ok) ttsLogged = true;
      res(ok);
    };
    const guard = setTimeout(() => finish('timeout'), 15000);
    u.onstart = () => { started = true; };
    u.onend = () => finish('end'); u.onerror = e => finish(e.error || 'error');
    synth.speak(u);
  });
}
export function stopSpeak() { try { const s = window.speechSynthesis; if (s?.speaking || s?.pending) s.cancel(); } catch (e) { /* bỏ qua */ } }
