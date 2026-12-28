// Quick Talk: trả lời câu hỏi đời thường. Thứ tự nhận xét: ý → ngữ pháp → phát âm.
import { h, icon, shuffle, toast } from './dom.js';
import { listenLong, cancelListen, speak, stopSpeak, dbg } from './speech.js';
import { scoreSentence } from './score.js';
import { store, DAILY_TALKS } from './store.js';
import { speakItem, MSG } from './round.js';
import { getKey, setKey, testKey, review } from './ai.js';

const btn = (cls, label, onclick) => h('button', { class: 'btn ' + cls, type: 'button', onclick }, label);
const hearBtn = (text, label = 'Hear it', rate = 0.85) => h('button', { class: 'hearbtn', type: 'button', 'aria-label': label, onclick: () => speak(text, rate) }, icon('speaker'));

const plain = w => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');

/** Đánh dấu các đoạn trong câu trả lời (so khớp không phân biệt hoa thường, theo ranh giới từ). */
function mark(text, frags, cls) {
  const spans = [];
  for (const f of frags.filter(Boolean)) {
    const re = new RegExp(`(?<![A-Za-z'])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z'])`, 'gi');
    for (const m of text.matchAll(re)) if (!spans.some(s => m.index < s[1] && m.index + m[0].length > s[0])) { spans.push([m.index, m.index + m[0].length]); break; }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  for (const [a, b] of spans) { out.push(text.slice(at, a), h('span', { class: cls }, text.slice(a, b))); at = b; }
  return [...out, text.slice(at)];
}

/** Câu chưa hỏi (ngẫu nhiên) trước, rồi tới câu hỏi đã lâu nhất. Thoát giữa chừng thì lần sau gặp lại đúng câu đó. */
function pickQuestion(all) {
  const cur = all.find(x => x.q === store.talkCurrent());
  const q = cur || shuffle(all).sort((a, b) => store.lastSeen('talk', 'q', a.q) - store.lastSeen('talk', 'q', b.q))[0];
  store.setTalkCurrent(q.q);
  return q;
}

export async function startTalk(root, ctx) {
  let abort;
  const ctrl = { aborted: false, auto: false, pause: false, onPause: () => {}, p: new Promise(r => { abort = () => { ctrl.aborted = true; r('abort'); }; }) };
  const segs = h('div', { class: 'segs' });
  const body = h('div', { class: 'stage-body' });
  const close = h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => {
    if (!confirm('Leave Quick Talk? You can continue this question later.')) return;
    abort(); ctx.go('home');
  } }, '✕');
  root.replaceChildren(h('div', { class: 'round talk', dataset: { stage: 'talk' } }, h('div', { class: 'top' }, close, segs), body));
  const show = (...kids) => { body.replaceChildren(h('div', { class: 'talkscreen' }, ...kids)); window.scrollTo(0, 0); };
  /** Hiện một màn và chờ người dùng bấm: build(done) trả về các phần tử. Trả về null khi thoát. */
  const screen = async build => {
    let done; const p = new Promise(r => { done = r; });
    show(...build(done));
    const r = await Promise.race([p, ctrl.p]);
    return ctrl.aborted ? null : r;
  };

  while (!ctrl.aborted && !store.talkDone()) {
    const n = store.talksToday();
    segs.replaceChildren(...Array.from({ length: DAILY_TALKS }, (_, i) => h('i', { class: i < n ? 'ok' : i === n ? 'cur' : '' })));
    const q = pickQuestion(ctx.data.talk);
    dbg(`TALK ${n + 1}: "${q.q}"`);

    let answer, sentences, remember = '';
    for (;;) {
      answer = await ask(q, n);
      if (ctrl.aborted) return;
      let r = null;
      if (getKey()) {
        r = await check(q, answer);
        if (ctrl.aborted) return;
      }
      if (!r) { // chưa kết nối AI, hoặc AI lỗi và người dùng chọn câu mẫu
        sentences = q.a.match(/[^.!?]+[.!?]+/g).map(s => s.trim());
        const go = await screen(done => [
          h('h1', {}, 'Compare with a sample answer'),
          h('div', { class: 'tlabel' }, 'You said'), h('p', { class: 'said' }, answer),
          h('div', { class: 'better' }, h('div', {}, h('div', { class: 'tlabel' }, 'Sample answer'), h('p', {}, q.a)), hearBtn(q.a, 'Hear the sample answer')),
          getKey() ? null : h('p', { class: 'tnote' }, 'Connect the AI on the home screen to get feedback on your own answer.'),
          h('div', { class: 'tbtns' }, btn('ghost2', 'Answer again', () => done('again')), btn('talkbtn', 'Listen, then say it', () => done('next')))]);
        if (ctrl.aborted) return;
        if (go === 'again') continue;
        break;
      }
      if (await ideas(answer, r) === 'again') continue;
      if (ctrl.aborted) return;
      sentences = r.improved; remember = r.remember;
      if (await grammar(answer, r) === 'again') continue;
      break;
    }
    if (ctrl.aborted) return;
    await sayIt(sentences);
    if (ctrl.aborted) return;
    store.markSeen('talk', 'q', q.q);
    store.finishTalk({ q: q.q, a: sentences.join(' '), tip: remember });
  }
  if (!ctrl.aborted) ctx.go('talkdone');

  /* ---------- 1. trả lời ---------- */
  async function ask(q, n) {
    let text = '', resolve;
    const done = new Promise(r => { resolve = r; });
    const vi = h('button', { class: 'meaning', type: 'button', onclick: () => { vi.textContent = q.vi; vi.disabled = true; } }, 'Show meaning in Vietnamese');
    const live = h('p', { class: 'live' });
    const edit = h('textarea', { class: 'edit', rows: 4, 'aria-label': 'Your answer', autocapitalize: 'off', oninput: () => { text = edit.value; go.disabled = !text.trim(); } });
    const label = h('div', { class: 'tlabel' });
    const box = h('div', { class: 'answerbox' }, label, live, edit);
    const msg = h('p', { class: 'feed bad' });
    const mic = h('div', { class: 'bigmic' }, icon('mic'));
    const state = h('div', { class: 'mstate' });
    const tip = h('div', { class: 'mtip' });
    let session = null;
    const finish = btn('talkbtn finish', 'I’m finished', () => { finish.disabled = true; session?.stop(); });
    const micArea = h('div', { class: 'micarea' }, mic, state, tip, finish);
    const go = btn('talkbtn', 'Check my answer', () => { text = edit.value.trim(); if (text) resolve(text); });
    const more = btn('ghost2', 'Add more', () => turn('Go on.'));
    const start = btn('talkbtn rec', 'Start recording', () => turn(''));
    const again = btn('ghost2', 'Hear the question again', () => read());
    const ready = () => { micArea.hidden = true; actions.hidden = false; actions.replaceChildren(h('div', { class: 'addq' }, 'Take a moment to think'), again, start); };
    const actions = h('div', { class: 'tstack' });

    const setMic = s => {
      if (ctrl.aborted) return;
      mic.dataset.state = s;
      mic.replaceChildren(icon(s === 'prompt' ? 'speaker' : 'mic'));
      state.textContent = { prompt: 'Listen…', starting: 'Get ready…', listening: 'Speak now', hearing: 'Listening…', resume: 'Still listening…', finishing: 'Finishing…' }[s] || '';
      tip.textContent = ['prompt', 'starting', 'finishing'].includes(s) ? '' : 'Pauses are fine. Tap the button when you finish.';
    };
    /** Bỏ câu trả lời vừa nói, quay về màn hình chuẩn bị để nói lại từ đầu. */
    const retry = btn('ghost2', 'Try again', () => { text = ''; edit.value = ''; edit.hidden = true; box.hidden = true; msg.textContent = ''; dbg('TALK try again'); ready(); });
    /** Đọc câu hỏi rồi dừng, để người dùng nghĩ và tự bấm thu âm. */
    async function read() {
      msg.textContent = ''; box.hidden = true; actions.hidden = true; micArea.hidden = false; finish.hidden = true;
      setMic('prompt');
      if (!await speak(q.q, 0.9) && !ctrl.aborted) toast('The voice did not play. Turn off Silent Mode and check the volume.');
      if (!ctrl.aborted) ready();
    }
    async function turn(prompt) {
      text = edit.hidden ? text : edit.value.trim();
      msg.textContent = ''; actions.hidden = true; micArea.hidden = false;
      edit.hidden = true; live.hidden = false; live.textContent = text; label.textContent = 'You\'re saying'; box.hidden = !text;
      finish.hidden = true;
      setMic(prompt ? 'prompt' : 'starting');
      // Luôn phát một tiếng ngay trước khi nghe (tránh lỗi Safari, xem speech.js); bấm thu âm thì chỉ là tiếng rất nhỏ.
      if (!await (prompt ? speak(prompt, 0.9) : speak('a', 2, 0.01)) && prompt && !ctrl.aborted) toast('The voice did not play. Turn off Silent Mode and check the volume.');
      if (ctrl.aborted) return;
      const before = text;
      const join = t => [before, t].filter(Boolean).join(' ');
      session = listenLong({ onState: setMic, onText: t => { box.hidden = false; live.textContent = join(t); live.scrollIntoView({ block: 'nearest' }); } });
      finish.disabled = false; finish.hidden = false;
      const res = await session.done;
      finish.hidden = true;
      if (ctrl.aborted) return;
      text = join(res.text);
      const failed = !['ok', 'nospeech', 'deaf'].includes(res.status);
      if (failed || !res.text) msg.textContent = (MSG[res.status] || (res.status === 'ok' ? MSG.nospeech : `Error: ${res.error || res.status}`)).replace('Tap Start and speak after the model.', 'Tap Start recording, then speak.');
      else if (res.quiet) msg.textContent = 'It was quiet for a while, so the microphone turned off. Tap “Add more” to continue.';
      micArea.hidden = true; actions.hidden = false; live.hidden = true;
      if (text) {
        box.hidden = false; edit.hidden = false; edit.value = text; label.textContent = 'Your answer. Tap to fix words Safari got wrong.';
        go.disabled = false;
        actions.replaceChildren(h('div', { class: 'addq' }, 'Anything to add?'), h('div', { class: 'trow' }, retry, more), go);
      } else { box.hidden = true; ready(); }
    }
    show(h('div', { class: 'qnum' }, `Question ${n + 1} of ${DAILY_TALKS}`), h('h1', { class: 'q' }, q.q), vi, box, msg, h('div', { class: 'bottom' }, micArea, actions));
    read();
    const r = await Promise.race([done, ctrl.p]);
    if (!ctrl.aborted) dbg(`TALK answer: ${r}`);
    return ctrl.aborted ? '' : r;
  }

  /* ---------- 2. gửi AI ---------- */
  async function check(q, answer) {
    for (;;) {
      const note = h('p', {}, 'Reading your answer…');
      const longer = setTimeout(() => { note.textContent = 'Still reading your answer…'; }, 10000);
      show(h('div', { class: 'waiting' }, h('div', { class: 'spin' }), note));
      try {
        const r = await Promise.race([review(q.q, answer, waiting => { clearTimeout(longer); note.textContent = waiting ? 'The AI is busy. Trying again in a few seconds…' : 'Reading your answer…'; }), ctrl.p]);
        return ctrl.aborted ? null : r;
      } catch (e) {
        if (ctrl.aborted) return null;
        const go = await screen(done => [
          h('h1', {}, 'The AI could not check your answer'), h('p', { class: 'said' }, e.message), e.tries ? h('p', { class: 'tnote' }, 'Details: ' + e.tries) : null,
          h('div', { class: 'tstack bottom' }, btn('ghost2', 'Use the sample answer', () => done('sample')), btn('talkbtn', 'Try again', () => done('retry')))]);
        if (go !== 'retry') return null;
      } finally { clearTimeout(longer); }
    }
  }

  /* ---------- 3. ý và cách sắp xếp ---------- */
  function ideas(answer, r) {
    const row = (name, c, swap) => h('div', { class: 'crow' }, icon(c.ok ? 'check' : swap ? 'swap' : 'plus', c.ok ? 'good' : 'todo'), h('div', {}, h('b', {}, name), h('span', {}, c.note)));
    return screen(done => [
      h('h1', {}, r.headline),
      h('div', { class: 'tlabel' }, 'You said'), h('p', { class: 'said' }, mark(answer, r.misplaced, 'mk-order')),
      h('div', { class: 'tcard' }, row('Answers the question', r.answers_question), row('Enough detail', r.enough_detail), row('Order of ideas', r.order_of_ideas, true)),
      r.outline.length ? h('div', { class: 'better col' }, h('div', { class: 'tlabel' }, r.order_of_ideas.ok ? 'Your ideas in short' : 'A clearer order'),
        h('ol', {}, r.outline.map(o => h('li', {}, h('b', {}, o.label.replace(/:?\s*$/, ': ')), o.points)))) : null,
      h('div', { class: 'tbtns' }, btn('ghost2', 'Answer again', () => done('again')), btn('talkbtn', 'Check grammar', () => done('next')))]);
  }

  /* ---------- 4. ngữ pháp và từ ---------- */
  function grammar(answer, r) {
    const k = r.fixes.length, all = r.improved.join(' ');
    return screen(done => [
      h('h1', {}, k ? `${k} ${k > 1 ? 'things' : 'thing'} to fix` : 'No grammar mistakes'),
      h('div', { class: 'tlabel' }, 'You said'), h('p', { class: 'said' }, mark(answer, r.fixes.flatMap(f => f.wrong), 'mk-bad')),
      k ? h('div', { class: 'tcard' }, r.fixes.map(f => h('div', { class: 'fixrow' }, h('b', {}, h('i', { class: 'no' }, f.wrong.join(', ')), ' → ', h('i', { class: 'yes' }, f.right.join(', '))), h('span', {}, f.why)))) : null,
      h('div', { class: 'better' }, h('div', {}, h('div', { class: 'tlabel' }, 'Your ideas, said better'), h('p', {}, all)), hearBtn(all, 'Hear the better answer')),
      h('div', { class: 'tstack bottom' }, btn('talkbtn', 'Listen, then say it', () => done('next')))]);
  }

  /* ---------- 5. đọc lại từng câu, chấm phát âm ---------- */
  async function sayIt(sentences) {
    for (;;) {
      const results = [];
      ctrl.auto = true; ctrl.pause = false; // nút "Listen, then say it" chính là Start
      for (let i = 0; i < sentences.length; i++) {
        const text = sentences[i];
        const line = h('div', { class: 'sentence' }, text.split(/\s+/).map(w => h('span', { class: 'w' }, w + ' ')));
        let last = null;
        await speakItem(ctrl, {
          text, rate: 0.85, maxMs: 16000, failMs: 2800,
          mount: (feed, controls) => body.replaceChildren(h('div', { class: 'echoscreen', dataset: { target: text } },
            h('div', { class: 'textbox' }, h('div', { class: 'qnum' }, `Sentence ${i + 1} of ${sentences.length}`), line), feed, controls)),
          grade: (res, t) => {
            const s = scoreSentence(text, res.alts, [], 0.85);
            last = s.words;
            const missed = s.words.filter(w => !w.hit);
            dbg(`TALK SAY "${text}" try ${t} → ${s.ok ? 'PASS' : 'FAIL'} · ${Math.round(s.ratio * 100)}%${missed.length ? ' · missed: ' + missed.map(w => `${w.n}→${w.heard || '(nothing)'}`).join(', ') : ''}`);
            const shown = [...line.children];
            s.words.forEach((w, k) => { shown[k]?.classList.toggle('hit', w.hit); shown[k]?.classList.toggle('miss', !w.hit); });
            return { ok: s.ok, result: { ok: s.ok }, msg: 'Words in red were not clear.' };
          },
        });
        if (ctrl.aborted) return;
        results.push(last || text.split(/\s+/).map(w => ({ w, skipped: true })));
      }
      const words = results.flat(), said = words.filter(w => !w.skipped), missed = said.filter(w => !w.hit);
      const uniq = missed.filter((w, i) => missed.findIndex(x => x.n === w.n) === i).slice(0, 5);
      const last = store.talksToday() + 1 >= DAILY_TALKS;
      const go = await screen(done => [
        h('h1', {}, !said.length ? 'Skipped' : missed.length ? 'Almost there' : 'Every word was clear'),
        said.length ? h('p', { class: 'sub' }, `${said.length - missed.length} of ${said.length} words were clear.`) : null,
        h('div', { class: 'sentence small' }, words.map(w => h('span', { class: 'w' + (w.skipped ? '' : w.hit ? ' hit' : ' miss') }, w.w + ' '))),
        uniq.length ? h('div', { class: 'tcard' }, uniq.map(w => h('div', { class: 'wrow' },
          h('div', {}, h('b', {}, plain(w.w)), h('span', {}, w.heard ? `Sounded like “${w.heard}”` : 'I didn\'t catch this word')), hearBtn(plain(w.w), 'Hear ' + plain(w.w), 0.75)))) : null,
        h('div', { class: 'tbtns' }, btn('ghost2', 'Say it again', () => done('again')), btn('talkbtn', last ? 'Finish' : 'Next question', () => done('next')))]);
      if (ctrl.aborted || go !== 'again') return;
    }
  }
}

/* ---------- xong các câu trong ngày ---------- */
export function renderTalkDone(root, ctx) {
  const items = store.talkItems(), tips = [...new Set(items.map(x => x.tip).filter(Boolean))].slice(0, 2);
  root.replaceChildren(h('div', { class: 'round talk' }, h('div', { class: 'talkscreen' },
    h('h1', { class: 'q' }, 'Quick Talk is done for today'), h('p', { class: 'sub' }, `${DAILY_TALKS} new questions open tomorrow.`),
    tips.length ? h('div', { class: 'better col' }, h('div', { class: 'tlabel' }, 'Remember for tomorrow'), tips.map(t => h('b', { class: 'tip' }, t))) : null,
    h('div', { class: 'tlabel' }, 'Your answers, improved'),
    h('div', { class: 'tcard' }, items.map(x => h('div', { class: 'fixrow' }, h('span', {}, x.q), h('b', {}, x.a)))),
    h('div', { class: 'tstack bottom' }, btn('talkbtn', 'Back to home', () => ctx.go('home'))))));
}

/* ---------- kết nối AI ---------- */
export function renderTalkSettings(root, ctx, { then, back = 'home' } = {}) {
  const has = !!getKey();
  const input = h('input', { id: 'aikey', type: 'password', placeholder: has ? 'Saved. Paste a new key to replace it' : 'Paste your key here', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'feed' });
  const leave = () => ctx.go(then || back);
  const save = btn('talkbtn', has ? 'Save new key' : 'Save and test', async () => {
    const key = input.value.trim();
    if (!key) { msg.className = 'feed bad'; msg.textContent = 'Paste your API key first.'; return; }
    save.disabled = true; msg.className = 'feed'; msg.textContent = 'Testing your key…';
    try { await testKey(key); setKey(key); input.value = ''; if (!then) toast('AI connected'); leave(); }
    catch (e) { msg.className = 'feed bad'; msg.textContent = e.message; save.disabled = false; }
  });
  const fact = (t, d) => h('div', { class: 'fixrow' }, h('b', {}, t), h('span', {}, d));
  root.replaceChildren(h('div', { class: 'round talk' }, h('div', { class: 'top' }, h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => ctx.go(back) }, '✕')),
    h('div', { class: 'talkscreen' },
      h('h1', { class: 'q' }, 'Connect the AI that corrects you'),
      h('p', { class: 'sub' }, 'Quick Talk uses Google Gemini to check your ideas, grammar and word choice. It is free and needs no bank card.'),
      h('ol', { class: 'steps' },
        h('li', {}, h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'Open Google AI Studio'), ' and sign in.'),
        h('li', {}, 'Create an API key and copy it.'), h('li', {}, 'Come back here and paste it. You do this only once.')),
      h('label', { for: 'aikey', class: 'flabel' }, 'Gemini API key'), input, msg,
      h('div', { class: 'tcard' }, fact('Your key stays in this browser', 'It is not saved on GitHub. Do not share it.'), fact('Google can read your answers', 'On the free plan, Google may use them to improve its products. Do not say private things.'), fact('Your voice is not sent to Google', 'Quick Talk sends only the text of your answer.')),
      h('div', { class: 'tstack bottom' }, save, has
        ? btn('ghost', 'Remove my key', () => { if (confirm('Remove the API key from this browser?')) { setKey(''); ctx.go('home'); } })
        : btn('ghost', 'Use sample answers instead', () => { store.skipAI(); leave(); })))));
}
