import { h, icon, sleep, shuffle, toast } from './dom.js';
import { listen, cancelListen, speak, stopSpeak, asrSupported, dbg } from './speech.js';
import { norm, matchWord, scoreSentence, priority, overallScore } from './score.js';
import { store } from './store.js';
import { pickFix } from './home.js';

const STAGE_NAME = { hear: 'Listen', word: 'Words', echo: 'Sentences' };

/* ---------- lập kế hoạch một lượt ---------- */
// Nút Practice: âm "Fix next" luôn đứng đầu, rồi tới các âm yếu/chưa đo khác (4 âm khác nhau nếu đủ nội dung).
function pickSounds(ctx, n = 4) {
  const st = store.sounds();
  const rank = {};
  for (const id of Object.keys(ctx.data.content)) rank[id] = priority(st[id]) + Math.random() * 0.05;
  const fix = pickFix(ctx);
  const sorted = Object.keys(rank).filter(id => !fix || id !== fix.id).sort((a, b) => rank[a] - rank[b]);
  const order = fix ? [fix.id, ...sorted] : sorted;
  const out = [];
  while (out.length < n) out.push(order[out.length % order.length]);
  return out;
}

const keyOf = (kind, x) => (kind === 'pairs' ? `${x[0]}/${x[1]}` : x[0]);

function buildPlan(ctx, soundId) {
  const ids = soundId ? [soundId, soundId, soundId, soundId] : pickSounds(ctx, 4);
  const pools = {};
  const take = (id, kind) => {
    // Chống lặp: mục chưa luyện (ngẫu nhiên) trước, rồi tới mục đã luyện lâu nhất.
    const q = pools[id + kind] || (pools[id + kind] = shuffle(ctx.data.content[id][kind])
      .sort((a, b) => store.lastSeen(id, kind, keyOf(kind, a)) - store.lastSeen(id, kind, keyOf(kind, b))
        || store.lastSeen('*', kind, keyOf(kind, a)) - store.lastSeen('*', kind, keyOf(kind, b)))); // rồi tránh mục vừa gặp ở âm khác
    const v = q.shift(); q.push(v); return v;
  };
  return {
    soundId: soundId || null,
    stages: [
      { key: 'hear', items: ids.map(id => { const [a, b, va, vb] = take(id, 'pairs'); return { sound: id, a, b, va, vb }; }) },
      { key: 'word', items: ids.map(id => {
        const w = take(id, 'words');
        return { sound: id, w: w[0], ipa: w[1], vi: w[2], hl: w[3] };
      }) },
      { key: 'echo', items: ids.map(id => { const [en, vi, focus] = take(id, 'sents'); return { sound: id, en, vi, focus }; }) },
    ],
  };
}

/* ---------- thành phần giao diện dùng chung ---------- */
function highlight(word, hl) {
  const i = hl ? word.toLowerCase().indexOf(hl.toLowerCase()) : -1;
  if (i < 0) return [word];
  return [word.slice(0, i), h('span', { class: 'hl' }, word.slice(i, i + hl.length)), word.slice(i + hl.length)];
}

const MIC_LABEL = {
  idle: 'START', prompt: 'LISTEN…', starting: 'GET READY…', listening: 'SPEAK NOW', hearing: 'LISTENING…',
  scoring: 'SCORING…', retry: 'LISTEN AGAIN, THEN REPEAT', done: '',
};
function micButton() {
  const btn = h('button', { class: 'mic', type: 'button' });
  const label = h('div', { class: 'mic-label' });
  const set = state => {
    btn.dataset.state = state;
    btn.setAttribute('aria-label', MIC_LABEL[state] || 'Microphone');
    btn.replaceChildren(icon(state === 'idle' ? 'play' : ['prompt', 'retry'].includes(state) ? 'speaker' : 'mic'));
    label.textContent = MIC_LABEL[state];
  };
  return { btn, set, el: h('div', { class: 'mic-wrap' }, btn, label) };
}

export const MSG = {
  nospeech: "I didn't hear anything. Tap Start and speak after the model.",
  deaf: 'Safari’s speech recognition is stuck (a known iPhone bug), it’s not your voice. Close Safari completely: open the app switcher, swipe Safari up, then open this page again.',
  denied: 'Microphone access is blocked. In Safari tap "aA" in the address bar → Website Settings → Microphone → Allow.',
  micbusy: 'The microphone is busy. Wait a moment, then tap Start.',
  unsupported: 'This browser does not support speech recognition. Open the app in Safari on iPhone.',
};

/* ---------- chặng 1: nghe phân biệt ---------- */
async function hearItem(body, it, ctrl) {
  const spoken = Math.random() < 0.5 ? 'a' : 'b';
  const opts = shuffle([{ k: 'a', w: it.a, vi: it.va }, { k: 'b', w: it.b, vi: it.vb }]);
  let answered = false, resolveFn;
  const done = new Promise(r => { resolveFn = r; });
  const playBtn = h('button', { class: 'bigplay', type: 'button', 'aria-label': 'Listen' }, icon('play'));
  let plays = 0, turn = 0;
  const hint = h('p', { class: 'sound-hint', hidden: true }, 'No sound? Turn off Silent Mode, turn the volume up, and check Bluetooth. Then tap ▶ again.');
  const play = async () => {
    const my = ++turn;
    if (++plays === 3) { hint.hidden = false; dbg(`HEAR "${it[spoken]}" replayed twice`); }
    playBtn.classList.add('playing'); playBtn.replaceChildren(icon('wave'));
    const ok = await speak(it[spoken], 0.8);
    if (my !== turn) return;
    if (!ok) hint.hidden = false;
    playBtn.classList.remove('playing'); playBtn.replaceChildren(icon('play'));
  };
  playBtn.onclick = play;
  const buttons = opts.map(o => h('button', {
    class: 'opt', type: 'button', dataset: { correct: o.k === spoken ? '1' : '0', word: o.w },
    onclick: async ev => {
      if (answered) return; answered = true; stopSpeak();
      const ok = o.k === spoken;
      dbg(`HEAR /${it.sound}/ played "${it[spoken]}", chose "${o.w}" → ${ok ? 'PASS' : 'FAIL'}`);
      ev.currentTarget.classList.add(ok ? 'right' : 'wrong');
      if (!ok) buttons.find(b => b.dataset.correct === '1').classList.add('right');
      await sleep(ok ? 750 : 1400);
      resolveFn(ok);
    },
  }, h('b', {}, o.w), h('span', {}, o.vi)));
  const skip = h('button', { class: 'skip', type: 'button', onclick: () => { if (answered) return; answered = true; stopSpeak(); dbg(`HEAR /${it.sound}/ played "${it[spoken]}" → SKIPPED`); resolveFn(false); } }, 'Skip →');
  body.replaceChildren(h('div', { class: 'hear', dataset: { spoken: it[spoken] } },
    playBtn, h('h2', {}, 'Which one did you hear?'), hint, h('div', { class: 'opts' }, buttons), skip));
  play();
  const r = await Promise.race([done, ctrl.p]);
  return r === 'abort' ? false : r;
}

/* ---------- chặng 2 và 3: đọc mẫu → nghe bạn → chấm → tự sang mục sau ----------
   Bấm Start một lần cho cả chặng (ctrl.auto). Mỗi lần nghe luôn đứng ngay sau một lần đọc mẫu, và không bao giờ
   bị ngắt giữa chừng (Skip bị khoá khi micro mở) → tránh lỗi Safari mô tả trong speech.js. */
export async function speakItem(ctrl, { text, rate, maxMs, mount, onModelDone = () => {}, grade, failMs }) {
  const mic = micButton();
  const feed = h('div', { class: 'feed' });
  let finished = false, final = null, resolveFn, startFn;
  const done = new Promise(r => { resolveFn = r; });
  const finish = res => { if (!finished) { finished = true; resolveFn(res); } };
  const dead = () => finished || ctrl.aborted;
  const say = (cls, t) => { feed.className = 'feed ' + cls; feed.textContent = t; };

  const skip = h('button', { class: 'skip', type: 'button', onclick: () => { stopSpeak(); finish(final || { ok: false, skipped: true }); } }, 'Skip →');
  const pause = h('button', { class: 'side', type: 'button', 'aria-label': 'Pause', onclick: () => { ctrl.pause = !ctrl.pause; ctrl.onPause(); } }, icon('pause'));
  ctrl.onPause = () => { pause.classList.toggle('on', ctrl.pause); pause.setAttribute('aria-label', ctrl.pause ? 'Pausing after this turn' : 'Pause'); };
  ctrl.onPause();
  mic.btn.onclick = () => startFn?.();
  mount(feed, h('div', { class: 'controls' }, pause, mic.el, skip));

  const set = s => {
    if (dead()) return;
    mic.set(s);
    mic.btn.disabled = s !== 'idle';
    pause.style.visibility = s === 'idle' ? 'hidden' : ''; // giữ chỗ để nút Start không lệch
    skip.disabled = ['starting', 'listening', 'hearing'].includes(s);
  };
  const waitStart = () => { ctrl.auto = false; ctrl.pause = false; ctrl.onPause(); set('idle'); return new Promise(r => { startFn = () => { startFn = null; ctrl.auto = true; r(); }; }); };

  (async () => {
    let attempts = 0;
    while (!dead()) {
      if (!ctrl.auto || ctrl.pause) { await waitStart(); if (dead()) return; say('', ''); }
      set('prompt');
      if (!await speak(text, rate) && !dead()) toast('The model voice did not play. Turn off Silent Mode and check the volume.');
      if (dead()) return;
      onModelDone();
      const res = await listen({ maxMs, onState: set });
      if (dead()) return;
      if (res.status !== 'ok') { // im lặng, kẹt micro, thiếu quyền… → dừng, chờ bấm Start
        say('bad', MSG[res.status] || `Error: ${res.error || res.status}`);
        ctrl.auto = false;
        continue;
      }
      set('scoring');
      attempts++;
      const g = grade(res, attempts);
      final = g.result;
      say(g.ok ? 'good' : 'bad', g.ok ? '✓ Nice, clear!' : g.msg);
      if (g.ok || attempts >= 2) {
        set('done');
        await sleep(g.ok ? 1000 : failMs);
        return finish(final);
      }
      set('retry');
      await sleep(failMs);
    }
  })();

  const r = await Promise.race([done, ctrl.p]);
  return r === 'abort' ? { ok: false, skipped: true } : r;
}

function wordItem(body, it, ctrl) {
  const wordEl = h('div', { class: 'bigword' }, highlight(it.w, it.hl));
  return speakItem(ctrl, {
    text: it.w, rate: 0.8, maxMs: 12000, failMs: 1800,
    mount: (feed, controls) => body.replaceChildren(h('div', { class: 'wordscreen', dataset: { target: it.w } },
      wordEl, h('div', { class: 'ipa' }, `/${it.ipa}/`), h('div', { class: 'vi' }, it.vi), feed, controls)),
    grade: (res, n) => {
      const m = matchWord(it.w, res.alts);
      dbg(`WORD /${it.sound}/ "${it.w}" try ${n} → ${m.ok ? 'PASS' : `FAIL (heard "${m.heard}")`}`);
      if (m.ok) wordEl.classList.add('ok'); else if (n >= 2) wordEl.classList.add('bad');
      return {
        ok: m.ok, result: { ok: m.ok, heard: m.heard },
        msg: m.heard ? `Sounded like “${m.heard}”.` : `I didn't catch “${it.w}”.`,
      };
    },
  });
}

function echoItem(body, it, ctrl) {
  const words = it.en.split(/\s+/);
  const isFocus = w => it.focus.includes(norm(w));
  const blocks = h('div', { class: 'blocks' }, words.map(w => h('i', { style: `width:${Math.max(28, w.length * 11)}px` })));
  const textEl = h('div', { class: 'sentence', hidden: true }, words.map((w, i) => h('span', { class: 'w' + (isFocus(w) ? ' focus' : '') }, w + (i < words.length - 1 ? ' ' : ''))));
  const viEl = h('div', { class: 'vi', hidden: true }, it.vi);
  return speakItem(ctrl, {
    text: it.en, rate: 0.85, maxMs: 16000, failMs: 2800,
    mount: (feed, controls) => body.replaceChildren(h('div', { class: 'echoscreen', dataset: { target: it.en } },
      h('div', { class: 'textbox' }, blocks, textEl, viEl), feed, controls)),
    onModelDone: () => { blocks.hidden = true; textEl.hidden = false; viEl.hidden = false; },
    grade: (res, n) => {
      const s = scoreSentence(it.en, res.alts, it.focus);
      const swaps = s.missed.map(w => `${w.n}→${w.heard || '(nothing)'}`).join(', ');
      dbg(`SENTENCE /${it.sound}/ "${it.en}" try ${n} → ${s.ok ? 'PASS' : 'FAIL'} · ${Math.round(s.ratio * 100)}% words, option ${s.option + 1} · focus: ${it.focus.join(', ')}${swaps ? ' · missed: ' + swaps : ''}`);
      [...textEl.children].forEach((sp, i) => { sp.classList.toggle('hit', !!s.words[i]?.hit); sp.classList.toggle('miss', !s.words[i]?.hit); });
      return {
        ok: s.ok, result: { ok: s.ok, soundOk: s.soundOk, ratio: s.ratio, heard: s.heard },
        msg: s.missed.length
          ? s.missed.map(w => (w.heard ? `“${w.n}” sounded like “${w.heard}”` : `I didn't catch “${w.n}”`)).join(' · ')
          : `Your /${it.sound}/ was clear, but other words were not. Heard: “${s.heard || '…'}”.`,
      };
    },
  });
}

/* ---------- tổng kết ---------- */
async function summary(body, items, results, ctrl) {
  const n = results.filter(r => r.ok).length;
  let resolveFn;
  const done = new Promise(r => { resolveFn = r; });
  const list = items.map(it => {
    const b = h('button', { class: 'bm' + (store.isSaved(it.en) ? ' on' : ''), type: 'button', 'aria-label': 'Save sentence', onclick: () => b.classList.toggle('on', store.toggleSaved({ en: it.en, vi: it.vi })) }, icon('bookmark'));
    return h('div', { class: 'line' }, h('div', {}, h('div', { class: 'en' }, it.en), h('div', { class: 'vi' }, it.vi)), b);
  });
  body.replaceChildren(h('div', { class: 'summary' },
    h('div', { class: 'sum-ic' }, icon('mic')),
    h('h2', { class: 'sum-title' }, `${n} / ${items.length} clear`),
    h('div', { class: 'lines' }, list),
    h('p', { class: 'hint' }, 'Tap the bookmark to keep a sentence'),
    h('button', { class: 'btn primary', type: 'button', onclick: () => resolveFn() }, 'Continue')));
  await Promise.race([done, ctrl.p]);
}

/* ---------- chạy cả lượt ---------- */
export async function startRound(root, ctx, opts = {}) {
  let abort;
  const ctrl = { aborted: false, auto: false, pause: false, onPause: () => {}, p: new Promise(r => { abort = () => { ctrl.aborted = true; r('abort'); }; }) };
  // Khoá máy hoặc chuyển app: để lượt nói hiện tại tự xong rồi dừng, không ngắt micro.
  const onHide = () => { if (document.hidden && ctrl.auto) { ctrl.pause = true; ctrl.onPause(); } };
  document.addEventListener('visibilitychange', onHide);
  ctrl.p.then(() => document.removeEventListener('visibilitychange', onHide));
  const plan = opts.plan || buildPlan(ctx, opts.soundId);
  const segs = h('div', { class: 'segs' });
  const chip = h('div', { class: 'sound-chip' });
  const body = h('div', { class: 'stage-body' });
  const close = h('button', {
    class: 'x', type: 'button', 'aria-label': 'Close',
    onclick: () => { if (confirm('Leave this session?')) { abort(); cancelListen(); stopSpeak(); ctx.go('home'); } },
  }, '✕');
  const screen = h('div', { class: 'round' }, h('div', { class: 'top' }, close, segs), chip, body);
  root.replaceChildren(screen);

  const paint = (count, cur, res) => segs.replaceChildren(...Array.from({ length: count }, (_, i) =>
    h('i', { class: i < res.length ? (res[i].ok ? 'ok' : 'bad') : i === cur ? 'cur' : '' })));

  const results = {};
  const runners = { hear: hearItem, word: wordItem, echo: echoItem };
  for (let s = 0; s < plan.stages.length; s++) {
    const st = plan.stages[s];
    screen.dataset.stage = st.key;
    if (s > 0) {
      body.replaceChildren(h('div', { class: 'upnext' }, h('small', {}, 'UP NEXT'), h('div', {}, STAGE_NAME[st.key])));
      chip.textContent = '';
      await Promise.race([sleep(1100), ctrl.p]);
      if (ctrl.aborted) return;
    }
    ctrl.auto = false; // mỗi chặng bấm Start một lần
    const res = [];
    for (let i = 0; i < st.items.length; i++) {
      paint(st.items.length, i, res);
      chip.textContent = `/${st.items[i].sound}/`;
      let out = await runners[st.key](body, st.items[i], ctrl);
      if (ctrl.aborted) return;
      if (typeof out === 'boolean') out = { ok: out };
      res.push(out);
      const it = st.items[i];
      const kind = { hear: 'pairs', word: 'words', echo: 'sents' }[st.key];
      const key = it.a ? keyOf(kind, [it.a, it.b]) : it.w || it.en;
      store.markSeen(it.sound, kind, key); store.markSeen('*', kind, key);
      // Bỏ qua khi chưa nói lần nào thì không tính vào điểm của âm.
      if (out.skipped) dbg(`${st.key.toUpperCase()} /${st.items[i].sound}/ skipped, not counted`);
      else if (st.key !== 'hear') store.record(st.items[i].sound, !!(out.soundOk ?? out.ok), st.key);
    }
    paint(st.items.length, -1, res);
    results[st.key] = res;
    dbg(`Stage ${st.key}: ${res.map(r => (r.ok ? '1' : '0')).join('')}`);
  }
  chip.textContent = ''; screen.dataset.stage = 'echo';
  await summary(body, plan.stages[2].items, results.echo, ctrl);
  if (ctrl.aborted) return;
  abort();
  store.pushScore(overallScore(store.sounds()));
  const n = store.finishRound();
  dbg(`Round ${n} today finished`);
  ctx.go('home', { sheet: {
    round: n, soundId: plan.soundId, plan,
    hear: results.hear.map(r => r.ok), word: results.word.map(r => r.ok), echo: results.echo.map(r => r.ok),
  } });
}
