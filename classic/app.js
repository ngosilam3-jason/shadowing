'use strict';

/* =====================================================================
   Phần 1 — Hàm thuần (không đụng tới giao diện, có test bằng node)
   ===================================================================== */

/** Tách văn bản thành câu: nhiều dòng → mỗi dòng một câu; một dòng → tách theo . ! ? */
function splitSentences(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean);
  const parts = lines.length > 1
    ? lines
    : ((lines[0] || '').match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)/g) || []);
  return parts.map(s => s.replace(/\s+/g, ' ').trim()).filter(s => /[A-Za-z0-9]/.test(s));
}

/** Đọc .srt / .vtt → [{start, end, text}] (giây) */
function parseSubs(text) {
  text = String(text).replace(/\r/g, '').replace(/^\uFEFF/, '');
  const re = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
  const sec = (h, m, s, ms) => (h ? +h : 0) * 3600 + +m * 60 + +s + +String(ms).padEnd(3, '0') / 1000;
  const out = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => re.test(l));
    if (i < 0) continue;
    const m = lines[i].match(re);
    const body = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!body) continue;
    const start = sec(m[1], m[2], m[3], m[4]), end = sec(m[5], m[6], m[7], m[8]);
    if (end > start) out.push({ start, end, text: body });
  }
  return out;
}

/** Gộp các cue ngắn thành câu hoàn chỉnh (kết thúc bằng . ! ?) */
function mergeCues(cues, maxLen = 14) {
  const out = [];
  let cur = null;
  for (const c of cues) {
    if (!cur) cur = { start: c.start, end: c.end, text: c.text };
    else { cur.end = c.end; cur.text += ' ' + c.text; }
    if (/[.!?]["'”’)\]]*$/.test(cur.text) || cur.end - cur.start >= maxLen) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Tự cắt câu theo khoảng lặng. data: Float32Array mono, sr: sample rate. */
function splitBySilence(data, sr, minPause = 0.45) {
  const dur = data.length / sr;
  const win = Math.max(1, Math.round(sr * 0.02));
  const n = Math.floor(data.length / win);
  if (n < 5) return [{ start: 0, end: dur }];
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; const o = i * win;
    for (let j = 0; j < win; j++) { const v = data[o + j]; s += v * v; }
    rms[i] = Math.sqrt(s / win);
  }
  const sorted = Float32Array.from(rms).sort();
  const p10 = sorted[Math.floor(n * 0.1)], p95 = sorted[Math.floor(n * 0.95)];
  const thr = Math.max(0.003, p10 * 3, p95 * 0.08);
  const step = win / sr;

  const runs = [];
  let s = -1;
  for (let i = 0; i < n; i++) {
    if (rms[i] > thr) { if (s < 0) s = i; }
    else if (s >= 0) { runs.push([s * step, i * step]); s = -1; }
  }
  if (s >= 0) runs.push([s * step, n * step]);

  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] < minPause) last[1] = r[1]; else merged.push([r[0], r[1]]);
  }
  const keep = merged.filter(r => r[1] - r[0] >= 0.35);
  if (!keep.length) return [{ start: 0, end: dur }];

  const padIn = 0.12, padOut = 0.18;
  return keep.map((r, i) => {
    const prevEnd = i ? keep[i - 1][1] : null;
    const nextStart = i < keep.length - 1 ? keep[i + 1][0] : null;
    const start = prevEnd == null ? Math.max(0, r[0] - padIn) : Math.max(r[0] - padIn, (prevEnd + r[0]) / 2);
    const end = nextStart == null ? Math.min(dur, r[1] + padOut) : Math.min(r[1] + padOut, (r[1] + nextStart) / 2);
    return { start, end };
  });
}

function fmt(t) {
  t = Math.max(0, t || 0);
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}

if (typeof module !== 'undefined') module.exports = { splitSentences, parseSubs, mergeCues, splitBySilence, fmt };

/* =====================================================================
   Phần 2 — Giao diện (chỉ chạy trong trình duyệt)
   ===================================================================== */
if (typeof document !== 'undefined') (function () {

  const $ = s => document.querySelector(s);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const SILENT = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) e.append(k);
    return e;
  }

  /* ---------- lưu trữ: IndexedDB cho bài học, localStorage cho cài đặt ---------- */
  const DB = (() => {
    let p;
    const open = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open('shadowing', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('lessons', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction('lessons', mode);
        const req = fn(t.objectStore('lessons'));
        t.oncomplete = () => res(req.result);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error);
      });
    };
    return {
      all: () => tx('readonly', s => s.getAll()),
      put: l => tx('readwrite', s => s.put(l)),
      del: id => tx('readwrite', s => s.delete(id)),
    };
  })();

  const store = {
    get(k, d) { try { const v = localStorage.getItem('sh_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sh_' + k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } },
  };

  /* ---------- trạng thái ---------- */
  const S = {
    lessons: [], cur: null, idx: 0,
    speed: store.get('speed', 1), loop: false, hide: false, revealed: false,
    takes: new Map(),          // idx → {blob,url}
    run: 0, busy: null,        // 'model' | 'take' | 'compare' | 'shadow'
    mic: null, rec: null, starting: false,
    audioURL: null,
    releaseMic: store.get('releaseMic', false),
  };
  const audio = new Audio();     // giọng mẫu (file audio)
  audio.preload = 'auto';
  audio.setAttribute('playsinline', '');
  const takeAudio = new Audio(); // bản ghi của người dùng
  takeAudio.setAttribute('playsinline', '');
  const model = { stop: null };  // hàm dừng thứ đang phát

  /* ---------- tiện ích giao diện ---------- */
  let toastTimer;
  function toast(msg, ms = 4200) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  function setStatus(msg, live) {
    const s = $('#status');
    s.textContent = msg || '';
    s.classList.toggle('live', !!live);
  }
  function show(view) {
    for (const v of ['home', 'add', 'practice']) $('#' + v).hidden = v !== view;
    if (view !== 'practice') leavePractice();
    window.scrollTo(0, 0);
  }

  /* ---------- trang chủ ---------- */
  function renderHome() {
    const ul = $('#lessons');
    ul.textContent = '';
    $('#empty').hidden = S.lessons.length > 0;
    for (const l of S.lessons) {
      const kind = l.type === 'tts' ? 'giọng máy' : 'file audio';
      ul.append(h('li', { class: 'card lesson' },
        h('button', { class: 'lesson-main', type: 'button', onclick: () => openLesson(l) },
          h('b', {}, l.title), h('span', {}, `${l.sentences.length} câu · ${kind}`)),
        h('button', { class: 'del', type: 'button', onclick: () => removeLesson(l) }, 'Xoá')));
    }
  }

  async function saveLesson(lesson) {
    S.lessons.unshift(lesson);
    try { await DB.put(lesson); }
    catch (e) { toast('Không lưu lâu dài được (có thể do chế độ riêng tư). Bài chỉ tồn tại tới khi đóng trang.'); }
    renderHome();
    show('home');
  }

  async function removeLesson(l) {
    if (!confirm(`Xoá bài "${l.title}"?`)) return;
    S.lessons = S.lessons.filter(x => x !== l);
    try { await DB.del(l.id); } catch (e) { /* bỏ qua */ }
    renderHome();
  }

  /* ---------- thêm bài: giọng đọc ---------- */
  function fillVoices() {
    const sel = $('#tVoice');
    const synth = window.speechSynthesis;
    const voices = synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
    const prev = sel.value;
    sel.textContent = '';
    if (!voices.length) { sel.append(h('option', { value: '' }, 'Mặc định của máy')); return; }
    voices.sort((a, b) => (b.lang === 'en-US') - (a.lang === 'en-US') || a.name.localeCompare(b.name));
    for (const v of voices) sel.append(h('option', { value: v.voiceURI }, `${v.name} (${v.lang})`));
    if (prev && voices.some(v => v.voiceURI === prev)) sel.value = prev;
  }
  if (window.speechSynthesis) {
    fillVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', fillVoices);
  }

  $('#formText').addEventListener('submit', e => {
    e.preventDefault();
    const sents = splitSentences($('#tText').value);
    if (!sents.length) return toast('Hãy dán ít nhất một câu tiếng Anh.');
    saveLesson({
      id: uid(), type: 'tts', created: Date.now(),
      title: $('#tTitle').value.trim() || 'Bài mới',
      voiceURI: $('#tVoice').value,
      sentences: sents.map(text => ({ text })),
    }).then(() => { $('#tTitle').value = ''; $('#tText').value = ''; });
  });

  /* ---------- thêm bài: file audio ---------- */
  let decoded = null;   // {file, data, sr} — giữ lại để kéo thanh trượt không phải giải mã lại
  let pending = null;   // {file, segs}

  async function decodeForSplit(file) {
    if (decoded && decoded.file === file) return decoded;
    if (file.size > 15e6) throw new Error('File lớn hơn 15 MB — hãy thêm file phụ đề (.srt/.vtt) hoặc dùng file ngắn hơn.');
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) throw new Error('Trình duyệt không hỗ trợ giải mã audio.');
    const arr = await file.arrayBuffer();
    let lastErr;
    for (const rate of [16000, 22050, 44100]) {
      try {
        const ctx = new AC(1, 1, rate);
        const buf = await new Promise((res, rej) => {
          const p = ctx.decodeAudioData(arr.slice(0), res, rej);
          if (p && p.then) p.then(res, rej);
        });
        decoded = { file, data: buf.getChannelData(0), sr: buf.sampleRate };
        return decoded;
      } catch (e) { lastErr = e; }
    }
    throw new Error('Không đọc được file audio này' + (lastErr && lastErr.message ? ' (' + lastErr.message + ')' : '') + '.');
  }

  async function analyzeAudio() {
    const f = $('#aFile').files[0], sub = $('#aSub').files[0], info = $('#aInfo');
    pending = null;
    $('#pauseBox').hidden = !!sub;
    if (!f) { info.textContent = ''; return; }
    info.textContent = 'Đang phân tích…';
    try {
      let segs, how;
      if (sub) {
        let cues = parseSubs(await sub.text());
        if (!cues.length) throw new Error('Không đọc được mốc thời gian trong file phụ đề (cần .srt hoặc .vtt).');
        if ($('#aMerge').checked) cues = mergeCues(cues);
        segs = cues; how = 'từ phụ đề';
      } else {
        const d = await decodeForSplit(f);
        segs = splitBySilence(d.data, d.sr, +$('#aPause').value).map(s => ({ ...s, text: '' }));
        how = 'tự tách theo khoảng lặng';
      }
      pending = { file: f, segs };
      info.textContent = `Tìm thấy ${segs.length} câu (${how}).`;
    } catch (err) {
      info.textContent = 'Lỗi: ' + err.message;
    }
  }
  let anaTimer;
  const reanalyze = () => { clearTimeout(anaTimer); anaTimer = setTimeout(analyzeAudio, 150); };
  $('#aFile').addEventListener('change', () => {
    const f = $('#aFile').files[0];
    if (f && !$('#aTitle').value) $('#aTitle').value = f.name.replace(/\.[^.]+$/, '');
    decoded = null; reanalyze();
  });
  $('#aSub').addEventListener('change', reanalyze);
  $('#aMerge').addEventListener('change', reanalyze);
  $('#aPause').addEventListener('input', () => { $('#aPauseVal').textContent = (+$('#aPause').value).toFixed(2); reanalyze(); });

  $('#formAudio').addEventListener('submit', e => {
    e.preventDefault();
    if (!pending) return toast('Hãy chọn file audio trước.');
    const { file, segs } = pending;
    saveLesson({
      id: uid(), type: 'audio', created: Date.now(),
      title: $('#aTitle').value.trim() || file.name,
      blob: file,
      sentences: segs.map(s => ({ start: s.start, end: s.end, text: s.text || '' })),
    }).then(() => {
      $('#aTitle').value = ''; $('#aFile').value = ''; $('#aSub').value = '';
      $('#aInfo').textContent = ''; pending = null; decoded = null;
    });
  });

  function addTab(which) {
    const t = which === 'text';
    $('#tabText').classList.toggle('on', t); $('#tabAudio').classList.toggle('on', !t);
    $('#formText').hidden = !t; $('#formAudio').hidden = t;
  }
  $('#tabText').onclick = () => addTab('text');
  $('#tabAudio').onclick = () => addTab('audio');
  $('#goText').onclick = () => { addTab('text'); show('add'); };
  $('#goAudio').onclick = () => { addTab('audio'); show('add'); };
  $('#addBack').onclick = () => show('home');
  $('#sample').onclick = () => saveLesson({
    id: uid(), type: 'tts', created: Date.now(), title: 'Bài mẫu: câu giao tiếp', voiceURI: '',
    sentences: [
      "I'd like a cup of coffee, please.",
      'Could you tell me how to get to the station?',
      'She sells seashells by the seashore.',
      "The weather's been absolutely beautiful this week.",
      "I'm thinking about taking a vacation next month.",
      'Would you mind if I opened the window?',
    ].map(text => ({ text })),
  });

  /* ---------- luyện tập ---------- */
  function label(l, i) {
    const s = l.sentences[i];
    return s.text || `Câu ${i + 1}  (${fmt(s.start)} – ${fmt(s.end)})`;
  }

  function openLesson(l) {
    stopAll(); freeLesson();
    S.cur = l; S.idx = 0; S.revealed = false;
    if (l.type === 'audio') {
      S.audioURL = URL.createObjectURL(l.blob);
      audio.src = S.audioURL; audio.load();
      audio.onerror = () => toast('Không phát được file audio này. Thử đổi sang mp3 hoặc m4a.');
    }
    show('practice');
    renderPractice();
  }

  function freeLesson() {
    for (const t of S.takes.values()) URL.revokeObjectURL(t.url);
    S.takes.clear();
    if (S.audioURL) { URL.revokeObjectURL(S.audioURL); S.audioURL = null; audio.removeAttribute('src'); audio.load(); }
  }
  function leavePractice() { stopAll(); releaseMic(); S.cur = null; freeLesson(); }

  function renderPractice() {
    const l = S.cur; if (!l) return;
    $('#pTitle').textContent = l.title;
    $('#pCount').textContent = `${S.idx + 1}/${l.sentences.length}`;
    const box = $('#sentence');
    box.textContent = label(l, S.idx);
    box.classList.toggle('blur', S.hide && !S.revealed);
    $('#prev').disabled = S.idx === 0;
    $('#next').disabled = S.idx === l.sentences.length - 1;
    document.querySelectorAll('.chip[data-speed]').forEach(c => c.classList.toggle('on', +c.dataset.speed === S.speed));
    $('#loop').classList.toggle('on', S.loop);
    $('#hide').classList.toggle('on', S.hide);
    $('#optRelease').checked = S.releaseMic;
    const ol = $('#sList');
    ol.textContent = '';
    l.sentences.forEach((_, i) => ol.append(h('li', {},
      h('button', { class: 'srow' + (i === S.idx ? ' cur' : ''), type: 'button', onclick: () => go(i) },
        h('span', { class: 'n' }, String(i + 1)),
        h('span', { class: 't' }, label(l, i)),
        S.takes.has(i) ? h('span', { class: 'tick' }, '✓') : null))));
    updateButtons();
  }

  function updateButtons() {
    const b = S.busy, rec = !!S.rec;
    $('#listen').textContent = b === 'model' ? '■ Dừng' : '▶ Nghe mẫu';
    $('#record').textContent = rec && b !== 'shadow' ? '■ Dừng ghi' : '● Ghi âm';
    $('#record').classList.toggle('live', rec);
    $('#playTake').textContent = b === 'take' ? '■ Dừng' : '▶ Bản của bạn';
    $('#compare').textContent = b === 'compare' ? '■ Dừng' : '⇄ Nghe so sánh';
    $('#shadow').textContent = b === 'shadow' ? '■ Dừng' : '🎧 Shadowing';
    const has = S.takes.has(S.idx);
    $('#playTake').disabled = !has && b !== 'take';
    $('#compare').disabled = !has && b !== 'compare';
  }
  function setBusy(k) { S.busy = k; updateButtons(); }

  function go(i) {
    const l = S.cur; if (!l) return;
    i = Math.max(0, Math.min(l.sentences.length - 1, i));
    stopAll();
    S.idx = i; S.revealed = false;
    renderPractice();
    const row = $('#sList').children[i];
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- phát giọng mẫu ---------- */
  function playModelAudio(seg) {
    return new Promise(res => {
      let done = false, timer;
      const finish = () => {
        if (done) return; done = true;
        clearInterval(timer); audio.pause(); audio.removeEventListener('ended', finish);
        model.stop = null; res();
      };
      model.stop = finish;
      audio.playbackRate = S.speed;
      audio.preservesPitch = true; audio.webkitPreservesPitch = true;
      audio.currentTime = seg.start;
      const p = audio.play();
      if (p && p.catch) p.catch(err => { toast('Không phát được: ' + (err && err.message || err)); finish(); });
      audio.addEventListener('ended', finish);
      timer = setInterval(() => { if (!audio.seeking && audio.currentTime >= seg.end - 0.02) finish(); }, 25);
    });
  }

  function playModelTTS(seg) {
    return new Promise(res => {
      const synth = window.speechSynthesis;
      if (!synth) { toast('Trình duyệt này không có giọng đọc.'); return res(); }
      synth.cancel();
      const u = new SpeechSynthesisUtterance(seg.text);
      const v = synth.getVoices().find(x => x.voiceURI === S.cur.voiceURI);
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'en-US';
      u.rate = S.speed;
      let done = false, guard;
      const finish = () => { if (done) return; done = true; clearTimeout(guard); model.stop = null; res(); };
      model.stop = () => { synth.cancel(); finish(); };
      u.onend = finish; u.onerror = finish;
      guard = setTimeout(finish, 90000);
      synth.speak(u);
    });
  }

  function playModel(idx) {
    const seg = S.cur.sentences[idx];
    return S.cur.type === 'audio' ? playModelAudio(seg) : playModelTTS(seg);
  }

  function playTake(idx) {
    return new Promise(res => {
      const t = S.takes.get(idx);
      if (!t) return res();
      let done = false;
      const finish = () => { if (done) return; done = true; takeAudio.onended = null; takeAudio.pause(); model.stop = null; res(); };
      model.stop = finish;
      takeAudio.src = t.url; takeAudio.playbackRate = 1;
      takeAudio.onended = finish; takeAudio.onerror = () => { toast('Không phát được bản ghi.'); finish(); };
      const p = takeAudio.play();
      if (p && p.catch) p.catch(err => { toast('Không phát được: ' + (err && err.message || err)); finish(); });
    });
  }

  /* ---------- ghi âm ---------- */
  function pickMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    for (const t of ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'])
      if (MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }
  async function getMic() {
    if (S.mic && S.mic.active) return S.mic;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder)
      throw Object.assign(new Error('Trình duyệt không hỗ trợ ghi âm (cần HTTPS và iOS 14.3 trở lên).'), { name: 'Unsupported' });
    S.mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    return S.mic;
  }
  function releaseMic() {
    if (S.mic) { S.mic.getTracks().forEach(t => t.stop()); S.mic = null; }
  }
  function micError(e) {
    let m;
    if (e && e.name === 'NotAllowedError') m = 'Chưa có quyền dùng micro. Trên iPhone: bấm "aA" trên thanh địa chỉ Safari › Cài đặt trang web › Micrô › Cho phép (hoặc Cài đặt › Safari › Micrô).';
    else if (e && e.name === 'NotFoundError') m = 'Không tìm thấy micro trên thiết bị.';
    else m = (e && e.message) || 'Không ghi âm được.';
    toast(m, 7000); setStatus(m);
  }

  function startMeter(stream) {
    let ctx, raf;
    const bar = $('#meterBar');
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128));
        bar.style.width = Math.min(100, m / 128 * 160) + '%';
        raf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { /* không có thanh mức âm thì thôi */ }
    return { stop() { cancelAnimationFrame(raf); try { ctx && ctx.close(); } catch (e) { /* */ } bar.style.width = '0'; } };
  }

  async function startRecording() {
    if (S.rec || S.starting) return;
    S.starting = true;
    try {
      const stream = await getMic();
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      const finished = new Promise(res => {
        rec.onstop = () => res(new Blob(chunks, { type: rec.mimeType || mime || 'audio/mp4' }));
      });
      rec.start();
      const t0 = performance.now();
      const r = { rec, finished, idx: S.idx, meter: startMeter(stream), timer: null };
      r.timer = setInterval(() => {
        const sec = (performance.now() - t0) / 1000;
        if (S.busy !== 'shadow') setStatus(`● Đang ghi… ${fmt(sec)}`, true);
        if (sec > 90) stopRecording();
      }, 200);
      S.rec = r;
      updateButtons();
    } finally { S.starting = false; }
  }

  async function stopRecording() {
    const r = S.rec; if (!r) return null;
    S.rec = null;
    clearInterval(r.timer); r.meter.stop();
    if (r.rec.state !== 'inactive') r.rec.stop();
    const blob = await r.finished;
    if (S.releaseMic) releaseMic();
    if (!S.cur) return null;
    updateButtons();
    if (blob.size < 800) { toast('Bản ghi trống — kiểm tra quyền micro.'); return null; }
    const old = S.takes.get(r.idx); if (old) URL.revokeObjectURL(old.url);
    S.takes.set(r.idx, { blob, url: URL.createObjectURL(blob) });
    renderPractice();
    return true;
  }

  /* ---------- các hành động ---------- */
  function stopAll() {
    S.run++;
    if (model.stop) model.stop();
    if (S.rec) stopRecording();
    S.busy = null;
    if (S.cur) { updateButtons(); setStatus(''); }
  }
  const begin = () => { stopAll(); return S.run; };

  const act = {
    async listen() {
      if (S.busy === 'model') return stopAll();
      const id = begin(); setBusy('model');
      do {
        await playModel(S.idx);
        if (id !== S.run) return;
        if (S.loop) await sleep(350);
      } while (S.loop && id === S.run);
      if (id === S.run) setBusy(null);
    },

    async record() {
      if (S.rec) { await stopRecording(); setStatus('Đã lưu bản ghi — bấm "Nghe so sánh".'); return; }
      begin();
      try { await startRecording(); setStatus('● Đang ghi… nói theo câu mẫu', true); }
      catch (e) { micError(e); }
    },

    async playTake() {
      if (S.busy === 'take') return stopAll();
      const id = begin(); setBusy('take');
      await playTake(S.idx);
      if (id === S.run) setBusy(null);
    },

    async compare() {
      if (S.busy === 'compare') return stopAll();
      if (!S.takes.has(S.idx)) return toast('Hãy ghi âm câu này trước.');
      const id = begin(); setBusy('compare');
      do {
        setStatus('Giọng mẫu…'); await playModel(S.idx);
        if (id !== S.run) return;
        await sleep(250); if (id !== S.run) return;
        setStatus('Giọng của bạn…'); await playTake(S.idx);
        if (id !== S.run) return;
        if (S.loop) await sleep(450);
      } while (S.loop && id === S.run);
      if (id === S.run) { setBusy(null); setStatus(''); }
    },

    async shadow() {
      if (S.busy === 'shadow') return stopAll();
      const id = begin();
      try { await startRecording(); } catch (e) { return micError(e); }
      if (id !== S.run) return;
      setBusy('shadow');
      setStatus('● Đang ghi — nói đuổi theo giọng mẫu (nên dùng tai nghe)', true);
      await playModel(S.idx);
      if (id !== S.run) return;
      await sleep(700);
      if (id !== S.run) return;
      await stopRecording();
      setBusy(null);
      setStatus('Xong. Bấm "Nghe so sánh" để so với giọng mẫu.');
    },
  };

  $('#listen').onclick = act.listen;
  $('#record').onclick = act.record;
  $('#playTake').onclick = act.playTake;
  $('#compare').onclick = act.compare;
  $('#shadow').onclick = act.shadow;
  $('#prev').onclick = () => go(S.idx - 1);
  $('#next').onclick = () => go(S.idx + 1);
  $('#pBack').onclick = () => show('home');
  document.querySelectorAll('.chip[data-speed]').forEach(c => c.onclick = () => {
    S.speed = +c.dataset.speed; store.set('speed', S.speed);
    // đổi tốc độ ngay cả khi đang phát file audio
    if (S.busy === 'model' || S.busy === 'compare' || S.busy === 'shadow') audio.playbackRate = S.speed;
    renderPractice();
  });
  $('#loop').onclick = () => { S.loop = !S.loop; renderPractice(); };
  $('#hide').onclick = () => { S.hide = !S.hide; S.revealed = false; renderPractice(); };
  $('#sentence').onclick = () => { if (S.hide) { S.revealed = !S.revealed; renderPractice(); } };
  $('#optRelease').onchange = e => { S.releaseMic = e.target.checked; store.set('releaseMic', S.releaseMic); if (S.releaseMic && !S.rec) releaseMic(); };

  // iOS chỉ cho phát âm thanh khi có chạm của người dùng: "mở khoá" phần tử phát bản ghi ở lần chạm đầu tiên
  let unlocked = false;
  addEventListener('pointerdown', () => {
    if (unlocked) return; unlocked = true;
    takeAudio.src = SILENT;
    const p = takeAudio.play();
    if (p && p.then) p.then(() => takeAudio.pause()).catch(() => { /* bỏ qua */ });
  }, { capture: true, once: false });

  document.addEventListener('visibilitychange', () => { if (document.hidden && S.cur) { stopAll(); releaseMic(); } });

  /* ---------- khởi động ---------- */
  (async function init() {
    const warn = [];
    if (!window.isSecureContext) warn.push('Trang này chưa chạy trên HTTPS nên trình duyệt sẽ chặn micro.');
    else if (!window.MediaRecorder) warn.push('Trình duyệt này chưa hỗ trợ ghi âm (iPhone cần iOS 14.3 trở lên).');
    if (warn.length) { const b = $('#banner'); b.textContent = warn.join(' '); b.hidden = false; }
    try { S.lessons = (await DB.all()).sort((a, b) => b.created - a.created); }
    catch (e) { S.lessons = []; }
    renderHome();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* không sao */ });
    }
  })();
})();
