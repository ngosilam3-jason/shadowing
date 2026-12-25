// Dialogues: máy nói một lượt, bạn đọc lượt của mình (câu soạn sẵn), app chấm rồi đi tiếp.
import { h, icon, sleep, toast } from './dom.js';
import { listenLong, cancelListen, speak, stopSpeak, dbg } from './speech.js';
import { scoreLine } from './score.js';
import { store, DAILY_DIALOGUES } from './store.js';
import { MSG } from './round.js';
import { nextDialogue } from './home.js';

const btn = (cls, label, onclick, ic) => h('button', { class: 'btn ' + cls, type: 'button', onclick }, ic ? icon(ic) : null, label);
const closeBtn = onclick => h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick }, '✕');
const RATE = 0.95; // gần tốc độ nói thường

/** Ghép các phương án chữ của từng phiên nghe thành các câu trả lời có thể có (tối đa 60). */
function combine(parts) {
  let out = [''];
  for (const p of parts) out = out.flatMap(a => p.map(b => (a + ' ' + b).trim())).slice(0, 60);
  return out.map(text => ({ text }));
}
/** Đã đọc gần hết câu chưa? Nếu mới tới giữa (ngừng lấy hơi) thì mở mic nghe tiếp. */
function readAll(line, parts) {
  if (parts.length >= 3) return true;
  const s = scoreLine(line, combine(parts)), n = s.words.length;
  return s.reached >= n - 2 || s.heard.split(' ').length >= n - 1;
}

export function startDialogue(root, ctx, { id }) {
  const d = ctx.data.dialogues.find(x => x.id === id);
  if (!d) return ctx.go('home');
  root.replaceChildren(h('div', { class: 'round dlg' }, h('div', { class: 'top' }, closeBtn(() => ctx.go('home'))),
    h('div', { class: 'dintro' },
      h('div', { class: 'dtopic' }, d.topic), h('h1', {}, d.title), h('p', { class: 'dscene' }, d.scene),
      h('div', { class: 'card facts' }, [[d.who, 'The app speaks'], ['You', 'You read your lines aloud'], ['Length', `${Math.floor(d.lines.length / 2)} lines each`]]
        .map(([a, b]) => h('div', {}, h('span', {}, a), h('b', {}, b)))),
      h('h2', { class: 'sec' }, 'Useful phrases'),
      h('div', { class: 'phrases' }, d.phrases.map(([en, vi]) => h('div', {}, h('b', {}, en), h('span', {}, vi)))),
      h('div', { class: 'tstack bottom' }, btn('dlgbtn', 'Start', () => run(root, ctx, d))))));
}

async function run(root, ctx, d) {
  let abort, busy = true;
  const ctrl = { aborted: false, p: new Promise(r => { abort = () => { ctrl.aborted = true; r('abort'); }; }) };
  const turns = []; // [câu của máy, câu của bạn]
  for (let i = 0; i < d.lines.length; i += 2) turns.push([d.lines[i], d.lines[i + 1]]);
  const mine = turns.filter(t => t[1]), results = [];
  const segs = h('div', { class: 'segs', role: 'img', 'aria-label': 'Line progress' });
  const chat = h('div', { class: 'chat' }), panel = h('div', { class: 'dpanel' });
  root.replaceChildren(h('div', { class: 'round dlg' }, h('div', { class: 'top' },
    closeBtn(() => { if (busy && !confirm('Leave this dialogue?')) return; abort(); cancelListen(); stopSpeak(); ctx.go('home'); }), segs), chat, panel));
  const paint = () => segs.replaceChildren(...mine.map((_, i) => h('i', { class: i < results.length ? (results[i].ok ? 'ok' : 'bad') : i === results.length ? 'cur' : '' })));
  const add = el => { chat.append(el); chat.scrollTop = chat.scrollHeight; return el; };
  const toBottom = () => { chat.scrollTop = chat.scrollHeight; };

  /** Khung dưới khi máy nói hoặc khi mic đang nghe. */
  function stage({ label, line, dim, left, onLeft, leftOff, onSkip, skipOff }) {
    const face = h('button', { class: 'dmic', type: 'button', disabled: true });
    const state = h('div', { class: 'mstate' }), tip = h('div', { class: 'mtip' });
    const l = h('button', { class: 'dhear', type: 'button', disabled: leftOff, onclick: () => onLeft(l) }, icon('speaker'), left);
    panel.replaceChildren(h('div', { class: 'dlabel' + (dim ? ' dim' : '') }, label), h('div', { class: 'dline' + (dim ? ' dim' : ''), dataset: { target: line } }, line),
      h('div', { class: 'dctl' }, l, face, h('button', { class: 'dskip', type: 'button', disabled: skipOff, onclick: onSkip }, 'Skip')), state, tip);
    toBottom();
    return (s, text, note = '', onTap) => {
      face.dataset.state = s; face.replaceChildren(icon(s === 'prompt' ? 'speaker' : 'mic'));
      face.disabled = !onTap; face.onclick = onTap || null; face.setAttribute('aria-label', onTap ? 'I’m finished' : text);
      state.textContent = text; tip.textContent = note;
    };
  }

  const youBubble = (line, res) => h('div', { class: 'bub you' }, h('div', {}, res?.words && res.missed.length ? marked(res) : line), res?.ok ? icon('check', 'ok') : null);
  const marked = res => res.words.map((w, i) => [i ? ' ' : '', w.hit ? w.w : h('span', { class: 'miss' }, w.w)]).flat();
  const why = res => res.missed.slice(0, 3).map(w => (w.heard ? `“${plain(w.w)}” sounded like “${w.heard}”.` : `I didn’t catch “${plain(w.w)}”.`)).join(' ');
  const plain = w => w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');

  /** Nghe một lần. cue: phát tiếng rất nhỏ trước khi mở mic (khi không đứng ngay sau giọng máy). */
  async function hearMe(line, cue) {
    let session = null;
    const many = (line.match(/[.?!](\s|$)/g) || []).length > 1;
    const base = many ? 'Read every sentence. A short pause is fine.' : '';
    const set = stage({ label: 'Your line', line, left: 'Hear it', leftOff: true, skipOff: true });
    const stop = () => session?.stop();
    const onState = s => {
      if (ctrl.aborted) return;
      if (s === 'starting') set(s, 'Get ready…', base);
      else if (s === 'listening') set(s, 'Speak now', base, stop);
      else if (s === 'hearing') set(s, 'Listening…', base, stop);
      else if (s === 'resume') set(s, 'Keep going…', 'Tap the microphone when you finish.');
      else set(s, 'Checking…');
    };
    onState('starting');
    if (cue) { await speak('a', 2, 0.01); if (ctrl.aborted) return null; }
    session = listenLong({ onState, enough: (_, parts) => readAll(line, parts), maxEmpty: 1 });
    return session.done;
  }

  /** Chưa đạt: từ sai màu đỏ, chọn nghe mẫu / đọc lại / sang lượt sau. */
  function missed(line, res, message) {
    return new Promise(resolve => {
      const pick = v => { stopSpeak(); resolve(v); };
      panel.replaceChildren(h('div', { class: 'dbad' }, res ? 'Not clear yet' : 'I didn’t hear you'),
        h('div', { class: 'dline' + (res ? ' graded' : ''), dataset: { target: line } }, res ? marked(res) : line),
        h('p', { class: 'dwhy' }, message),
        h('div', { class: 'trow' }, btn('ghost2', 'Hear it', () => speak(line, 0.85), 'speaker'), btn('ghost2', 'Next line', () => pick('next'))),
        btn('dlgbtn', 'Try again', () => pick('again')));
      toBottom();
      ctrl.p.then(() => resolve('abort'));
    });
  }

  dbg(`DIALOGUE start: ${d.title}`);
  for (const [his, line] of turns) {
    paint();
    let skip = false, sample = false, wake;
    const skipped = new Promise(r => { wake = r; });
    const bubble = add(h('div', { class: 'bub his now' }, h('small', {}, d.who), h('div', {}, h('span', {}, his), icon('speaker'))));
    const set = stage({ label: line ? 'Your line is next' : 'Last line', line: line || '', dim: true, left: 'Mine', leftOff: !line,
      onLeft: b => { sample = !sample; b.classList.toggle('on', sample); b.setAttribute('aria-pressed', String(sample)); },
      skipOff: !line, onSkip: () => { skip = true; stopSpeak(); wake(); } });
    set('prompt', 'Listen…', line ? 'Get ready to read your line.' : '');
    const played = await Promise.race([speak(his, RATE), skipped.then(() => true), ctrl.p]);
    if (ctrl.aborted) return;
    if (!played) toast('The voice did not play. Turn off Silent Mode and check the volume.');
    bubble.classList.remove('now');
    if (!line) break;
    if (sample && !skip) { set('prompt', 'Listen to your line…'); await Promise.race([speak(line, 0.85), skipped, ctrl.p]); if (ctrl.aborted) return; }
    if (skip) { results.push({ line, ok: false }); add(youBubble(line)); dbg(`DIALOGUE line ${results.length} skipped`); continue; }

    let last = null;
    for (let n = 1; ; n++) {
      const out = await hearMe(line, n > 1);
      if (ctrl.aborted) return;
      const res = out.text ? scoreLine(line, combine(out.parts)) : null;
      dbg(`DIALOGUE line ${results.length + 1} "${line}" try ${n} → ${res ? `${res.ok ? 'PASS' : 'FAIL'} · ${Math.round(res.ratio * 100)}% words · heard "${res.heard}"` : out.status}`);
      if (res) last = res;
      if (res?.ok) break;
      const go = await missed(line, res, res ? why(res) : (MSG[out.status] || `Error: ${out.error || out.status}`).replace(/Tap Start and speak after the model\.|then tap Start\./, 'Tap Try again, then speak.'));
      if (ctrl.aborted) return;
      if (go === 'next') break;
    }
    results.push({ line, ok: !!last?.ok });
    add(youBubble(line, last)); paint();
    if (last?.ok) {
      panel.replaceChildren(h('div', { class: 'dgood' }, icon('check'), 'Clear!'), h('div', { class: 'dline graded' }, marked(last)));
      toBottom();
      await Promise.race([sleep(700), ctrl.p]);
      if (ctrl.aborted) return;
    }
  }
  busy = false;
  store.finishDialogue(d.id, results.filter(r => r.ok).length, results.length);
  dbg(`DIALOGUE done: ${d.title} ${results.filter(r => r.ok).length}/${results.length}`);
  result(root, ctx, d, results);
}

function result(root, ctx, d, results) {
  const good = results.filter(r => r.ok), bad = results.filter(r => !r.ok), done = store.dialoguesDone();
  const n = Math.min(store.dialoguesToday().length, DAILY_DIALOGUES);
  root.replaceChildren(h('div', { class: 'round dlg' }, h('div', { class: 'top' }, closeBtn(() => ctx.go('home'))),
    h('div', { class: 'dintro' },
      h('h1', {}, `${good.length} of ${results.length} lines clear`),
      h('p', { class: 'dscene' }, `${d.title}. ${done ? 'You’re done for today.' : `Dialogue ${n} of ${DAILY_DIALOGUES} today.`}`),
      bad.length ? h('div', { class: 'card again' }, h('small', {}, bad.length > 1 ? 'Practice these lines again' : 'Practice this line again'),
        bad.map(r => h('div', { class: 'rline' }, h('span', {}, r.line), h('button', { class: 'hearbtn', type: 'button', 'aria-label': 'Hear this line', onclick: () => speak(r.line, 0.85) }, icon('speaker'))))) : null,
      good.length ? h('div', { class: 'card' }, good.map(r => h('div', { class: 'rline' }, h('span', {}, r.line), icon('check', 'ok')))) : null,
      h('div', { class: 'tstack bottom' }, btn('ghost2', 'Do it again', () => run(root, ctx, d)),
        done ? btn('dlgbtn', 'Back to dialogues', () => ctx.go('home')) : btn('dlgbtn', 'Next dialogue', () => ctx.go('dialogue', { id: nextDialogue(ctx).id }))))));
  window.scrollTo(0, 0);
}
