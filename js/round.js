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

function buildPlan(ctx, soundId) {
  const ids = soundId ? [soundId, soundId, soundId, soundId] : pickSounds(ctx, 4);
  const pools = {};
  const take = (id, kind) => {
    const q = pools[id + kind] || (pools[id + kind] = shuffle(ctx.data.content[id][kind]));
    const v = q.shift(); q.push(v); return v;
  };
  return {
    soundId: soundId || null,
    stages: [
      { key: 'hear', items: ids.map(id => { const [a, b, va, vb] = take(id, 'pairs'); return { sound: id, a, b, va, vb }; }) },
      { key: 'word', items: ids.map(id => {
        const w = take(id, 'words');
        const pair = ctx.data.content[id].pairs.find(p => p[0].toLowerCase() === w[0].toLowerCase());
        return { sound: id, w: w[0], ipa: w[1], vi: w[2], hl: w[3], confuser: pair ? pair[1] : null };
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

function micButton() {
  const btn = h('button', { class: 'mic', type: 'button', 'aria-label': 'Tap to speak' }, icon('mic'));
  const label = h('div', { class: 'mic-label' }, 'TAP TO SPEAK');
  const set = (state, text) => {
    btn.dataset.state = state;
    label.textContent = text ?? ({ idle: 'TAP TO SPEAK', prompt: 'LISTEN…', starting: 'GET READY…', listening: 'SPEAK NOW', hearing: 'LISTENING…', scoring: 'SCORING…' }[state] || '');
  };
  return { btn, label, set, el: h('div', { class: 'mic-wrap' }, btn, label) };
}

const MSG = {
  nospeech: "I didn't hear anything. Tap the mic and speak a little louder.",
  deaf: 'Safari’s speech recognition is stuck (a known iPhone bug), it’s not your voice. Close Safari completely: open the app switcher, swipe Safari up, then open this page again.',
  denied: 'Microphone access is blocked. In Safari tap "aA" in the address bar → Website Settings → Microphone → Allow.',
  micbusy: 'The microphone is busy. Wait a moment, then tap again.',
  unsupported: 'This browser does not support speech recognition. Open the app in Safari on iPhone.',
};

/* ---------- chặng 1: nghe phân biệt ---------- */
async function hearItem(body, it, ctrl) {
  const spoken = Math.random() < 0.5 ? 'a' : 'b';
  const opts = shuffle([{ k: 'a', w: it.a, vi: it.va }, { k: 'b', w: it.b, vi: it.vb }]);
  let answered = false, resolveFn;
  const done = new Promise(r => { resolveFn = r; });
  const playBtn = h('button', { class: 'bigplay', type: 'button', 'aria-label': 'Listen' }, icon('play'));
  const play = async () => {
    playBtn.classList.add('playing'); playBtn.replaceChildren(icon('wave'));
    await speak(it[spoken], 0.8);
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
    playBtn, h('h2', {}, 'Which one did you hear?'), h('div', { class: 'opts' }, buttons), skip));
  play();
  const r = await Promise.race([done, ctrl.p]);
  return r === 'abort' ? false : r;
}

/* ---------- chặng 2: phát âm từ ---------- */
async function wordItem(body, it, ctrl) {
  const mic = micButton();
  const feed = h('div', { class: 'feed' });
  const wordEl = h('div', { class: 'bigword' }, highlight(it.w, it.hl));
  const spk = h('button', { class: 'side', type: 'button', 'aria-label': 'Hear the model', onclick: () => speak(it.w, 0.8) }, icon('speaker'));
  let resolveFn, attempts = 0, busy = false, finished = false, final = null;
  const done = new Promise(r => { resolveFn = r; });
  const skip = h('button', { class: 'skip', type: 'button', onclick: () => { if (finished) return; finished = true; cancelListen(); stopSpeak(); resolveFn(final || { ok: false, skipped: true }); } }, 'Skip →');
  const finish = res => { if (finished) return; finished = true; resolveFn(res); };

  body.replaceChildren(h('div', { class: 'wordscreen', dataset: { target: it.w } },
    wordEl, h('div', { class: 'ipa' }, `/${it.ipa}/`), h('div', { class: 'vi' }, it.vi), feed,
    h('div', { class: 'controls' }, spk, mic.el, skip)));
  mic.set('idle');
  speak(it.w, 0.8);

  mic.btn.onclick = async () => {
    if (busy || finished) return;
    busy = true; stopSpeak(); feed.textContent = ''; mic.set('prompt');
    const res = await listen({ prompt: it.w, rate: 0.8, onState: s => mic.set(s) });
    if (ctrl.aborted || finished) return;
    mic.set('scoring');
    await sleep(250);
    if (res.status === 'ok') {
      const m = matchWord(it.w, res.alts, it.confuser);
      dbg(`WORD /${it.sound}/ "${it.w}" try ${attempts + 1} → ${m.ok ? 'PASS' : `FAIL (heard "${m.heard}")`}`);
      if (m.ok) {
        wordEl.classList.add('ok'); feed.className = 'feed good'; feed.textContent = '✓ Nice, clear!';
        mic.set('idle', ''); busy = false;
        await sleep(1000);
        return finish({ ok: true, heard: m.heard });
      }
      attempts++;
      feed.className = 'feed bad';
      feed.textContent = m.confused ? `That sounded like “${m.confused}”. Heard: “${m.heard}”.` : `Heard: “${m.heard || '…'}”.`;
      if (attempts >= 2) {
        wordEl.classList.add('bad'); skip.textContent = 'Continue →'; skip.classList.add('strong');
        mic.set('idle', 'TWO TRIES USED');
        mic.btn.disabled = true; busy = false;
        feed.textContent += ' Let’s move on.';
        final = { ok: false, heard: m.heard };
        return;
      }
      mic.set('idle', 'TRY AGAIN'); busy = false;
      return;
    }
    feed.className = 'feed bad'; feed.textContent = MSG[res.status] || `Error: ${res.error || res.status}`;
    mic.set('idle'); busy = false;
  };
  const r = await Promise.race([done, ctrl.p]);
  return r === 'abort' ? { ok: false } : r;
}

/* ---------- chặng 3: nhắc lại câu ---------- */
async function echoItem(body, it, ctrl) {
  const mic = micButton();
  const feed = h('div', { class: 'feed' });
  const words = it.en.split(/\s+/);
  const isFocus = w => it.focus.includes(norm(w));
  const blocks = h('div', { class: 'blocks' }, words.map(w => h('i', { style: `width:${Math.max(28, w.length * 11)}px` })));
  const textEl = h('div', { class: 'sentence', hidden: true }, words.map((w, i) => h('span', { class: 'w' + (isFocus(w) ? ' focus' : '') }, w + (i < words.length - 1 ? ' ' : ''))));
  const viEl = h('div', { class: 'vi', hidden: true }, it.vi);
  const spk = h('button', { class: 'side', type: 'button', 'aria-label': 'Hear the model', onclick: () => speak(it.en, 0.85) }, icon('speaker'));
  let resolveFn, attempts = 0, busy = true, finished = false, final = null;
  const done = new Promise(r => { resolveFn = r; });
  const skip = h('button', { class: 'skip', type: 'button', onclick: () => { if (finished) return; finished = true; cancelListen(); stopSpeak(); resolveFn(final || { ok: false, skipped: true }); } }, 'Skip →');
  const finish = res => { if (finished) return; finished = true; resolveFn(res); };

  body.replaceChildren(h('div', { class: 'echoscreen', dataset: { target: it.en } },
    h('div', { class: 'textbox' }, blocks, textEl, viEl), feed,
    h('div', { class: 'controls' }, spk, mic.el, skip)));
  mic.set('idle', 'LISTEN FIRST…');
  mic.btn.disabled = true;

  await speak(it.en, 0.85);
  if (ctrl.aborted || finished) return { ok: false, skipped: true };
  blocks.hidden = true; textEl.hidden = false; viEl.hidden = false;
  mic.btn.disabled = false; mic.set('idle'); busy = false;

  mic.btn.onclick = async () => {
    if (busy || finished) return;
    busy = true; stopSpeak(); feed.textContent = ''; mic.set('prompt');
    const res = await listen({ prompt: it.en, rate: 0.85, maxMs: 16000, onState: s => mic.set(s) });
    if (ctrl.aborted || finished) return;
    mic.set('scoring'); await sleep(250);
    if (res.status === 'ok') {
      const s = scoreSentence(it.en, res.alts, it.focus);
      const swaps = s.missed.map(w => `${w.n}→${w.heard || '(nothing)'}`).join(', ');
      dbg(`SENTENCE /${it.sound}/ "${it.en}" try ${attempts + 1} → ${s.ok ? 'PASS' : 'FAIL'} · ${Math.round(s.ratio * 100)}% words, option ${s.option + 1} · focus: ${it.focus.join(', ')}${swaps ? ' · missed: ' + swaps : ''}`);
      [...textEl.children].forEach((sp, i) => { sp.classList.toggle('hit', !!s.words[i]?.hit); sp.classList.toggle('miss', !s.words[i]?.hit); });
      final = { ok: s.ok, soundOk: s.soundOk, ratio: s.ratio, heard: s.heard };
      if (s.ok) {
        feed.className = 'feed good'; feed.textContent = '✓ Nice, clear!'; mic.set('idle', ''); busy = false;
        await sleep(1300); return finish(final);
      }
      attempts++;
      feed.className = 'feed bad';
      feed.textContent = s.missed.length
        ? s.missed.map(w => (w.heard ? `“${w.n}” sounded like “${w.heard}”` : `I didn't catch “${w.n}”`)).join(' · ')
        : `Your /${it.sound}/ was clear, but other words were not. Heard: “${s.heard || '…'}”.`;
      if (attempts >= 2) {
        skip.textContent = 'Continue →'; skip.classList.add('strong'); mic.btn.disabled = true; mic.set('idle', 'TWO TRIES USED'); busy = false;
        return;
      }
      mic.set('idle', 'TRY AGAIN'); busy = false; return;
    }
    feed.className = 'feed bad'; feed.textContent = MSG[res.status] || `Error: ${res.error || res.status}`;
    mic.set('idle'); busy = false;
  };
  const r = await Promise.race([done, ctrl.p]);
  return r === 'abort' ? { ok: false } : r;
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
  const ctrl = { aborted: false, p: new Promise(r => { abort = () => { ctrl.aborted = true; r('abort'); }; }) };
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
    const res = [];
    for (let i = 0; i < st.items.length; i++) {
      paint(st.items.length, i, res);
      chip.textContent = `/${st.items[i].sound}/`;
      let out = await runners[st.key](body, st.items[i], ctrl);
      if (ctrl.aborted) return;
      if (typeof out === 'boolean') out = { ok: out };
      res.push(out);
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
  store.pushScore(overallScore(store.sounds()));
  ctx.session.rounds++;
  ctx.go('home', { sheet: {
    round: ctx.session.rounds, soundId: plan.soundId, plan,
    hear: results.hear.map(r => r.ok), word: results.word.map(r => r.ok), echo: results.echo.map(r => r.ok),
  } });
}
