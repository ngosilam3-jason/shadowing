import { h, icon, toast } from './dom.js';
import { VERSION } from './version.js';
import { store, DAILY_ROUNDS } from './store.js';
import { levelOf, priority, overallScore, scoreLabel } from './score.js';
import { getLog, logVoices, listVoices, currentVoice, setVoice, whenVoicesChange, speak } from './speech.js';

const LEVEL_NAME = { weak: 'Weak', almost: 'Almost', clear: 'Clear', none: 'Not measured yet' };

function spark(hist) {
  const W = 200, H = 44, pts = hist.slice(-20).map(x => x.s);
  const y = v => (H - 6 - (v / 100) * (H - 12)).toFixed(1);
  let list;
  if (!pts.length) list = [[4, H / 2], [W - 4, H / 2]];
  else if (pts.length === 1) list = [[4, y(pts[0])], [W - 4, y(pts[0])]];
  else list = pts.map((v, i) => [(4 + (i / (pts.length - 1)) * (W - 8)).toFixed(1), y(v)]);
  const last = list[list.length - 1];
  const wrap = h('div', { class: 'spark' });
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${list.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="4" fill="var(--bg)" stroke="var(--blue)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  return wrap;
}

/** Âm nên luyện tiếp (xem priority trong score.js); null khi mọi âm đã rõ. */
export function pickFix(ctx) {
  const st = store.sounds();
  const id = Object.keys(ctx.data.content).reduce((m, x) => (priority(st[x]) < priority(st[m]) ? x : m));
  const p = priority(st[id]);
  return p >= 3 ? null : { id, title: p < 1 ? 'Fix next' : p < 2 ? 'Start with' : 'Keep going' };
}

function voicePicker() {
  const sel = h('select', { 'aria-label': 'Model voice', onchange: () => { setVoice(sel.value); preview(); } });
  const preview = async () => { if (!await speak("Hi! Let's practice your pronunciation.", 0.9)) toast('This voice did not play. Try another one.'); };
  const box = h('div', { class: 'card voice' }, sel, h('button', { class: 'round-btn', type: 'button', 'aria-label': 'Preview voice', onclick: preview }, icon('play')));
  const note = h('p', { class: 'voice-note', hidden: true }, 'Safari offers only this US voice to websites. Voices you download may not appear here.');
  const fill = () => {
    const list = listVoices();
    sel.replaceChildren(...(list.length ? list.map(v => h('option', { value: v.uri }, v.label)) : [h('option', { value: '' }, 'iPhone default')]));
    sel.value = currentVoice();
    note.hidden = list.length > 1;
  };
  fill(); whenVoicesChange(fill);
  return h('div', {}, box, note);
}

export function renderHome(root, ctx, opts = {}) {
  const { rows, content } = ctx.data;
  const st = store.sounds();
  const lv = id => levelOf(st[id]?.h);
  const score = overallScore(st);
  const fix = pickFix(ctx);

  const fixCard = fix
    ? h('div', { class: 'card fix' },
      h('div', { class: 'badge lv-' + lv(fix.id) }, fix.id),
      h('div', { class: 'fix-text' },
        h('b', {}, fix.title),
        h('span', {}, content[fix.id].eg)),
      h('button', { class: 'round-btn', 'aria-label': 'Practice this sound', onclick: () => ctx.go('round', { soundId: fix.id }) }, icon('mic')))
    : h('div', { class: 'card fix' }, h('div', { class: 'fix-text' }, h('b', {}, 'Great work!'), h('span', {}, 'Every sound you have practiced is clear. Pick any sound to review.')));

  const grid = h('div', { class: 'grid' }, rows.flat().map(id => {
    const has = !!content[id];
    return h('button', {
      class: `cell lv-${lv(id)}${has ? '' : ' off'}`, type: 'button', 'aria-label': `Sound ${id}`,
      onclick: () => has ? ctx.go('round', { soundId: id }) : toast(`No lessons for /${id}/ yet.`),
    }, id);
  }));

  const n = Math.min(store.roundsToday(), DAILY_ROUNDS), done = store.dayDone();
  const day = h('div', { class: 'card day' + (done ? ' done' : '') },
    h('div', { class: 'day-text' }, h('b', {}, done ? 'Done for today!' : `Today: ${n} of ${DAILY_ROUNDS} rounds`),
      h('span', {}, done ? 'See you tomorrow.' : n ? 'Keep going.' : `Finish ${DAILY_ROUNDS} rounds to complete the day.`)),
    h('div', { class: 'day-dots' }, Array.from({ length: DAILY_ROUNDS }, (_, i) => h('i', { class: i < n ? 'on' : '' }))));

  const legend = h('div', { class: 'legend' }, ['weak', 'almost', 'clear', 'none'].map(k =>
    h('span', {}, h('i', { class: 'dot lv-' + k }), LEVEL_NAME[k])));

  const dbg = h('details', { class: 'dbg' },
    h('summary', {}, 'Technical log'),
    h('pre', {}, ''),
    h('div', { class: 'dbg-btns' },
      h('button', { class: 'btn-s', onclick: async () => {
        logVoices(); const txt = getLog() || '(empty)';
        dbg.querySelector('pre').textContent = txt;
        try { await navigator.clipboard.writeText(txt); toast('Log copied'); } catch (e) { toast('Select and copy it manually'); }
      } }, 'Show and copy'),
      h('button', { class: 'btn-s danger', onclick: () => { if (confirm('Delete all scores and progress?')) { store.reset(); ctx.go('home'); } } }, 'Reset progress')));

  root.replaceChildren(h('div', { class: 'home' },
    h('h1', {}, 'Pronunciation', h('span', { class: 'ver' }, VERSION)),
    h('div', { class: 'eyebrow' }, 'YOUR SCORE'),
    h('div', { class: 'scorerow' },
      h('div', { class: 'score' + (score == null ? ' none' : '') }, score == null ? '–' : String(score)),
      spark(store.history())),
    h('div', { class: 'scorelabel' }, scoreLabel(score)),
    day, fixCard,
    h('div', { class: 'eyebrow' }, 'ALL SOUNDS'),
    grid, legend,
    h('div', { class: 'eyebrow' }, 'MODEL VOICE'), voicePicker(), dbg,
    h('button', { class: 'fab' + (done ? ' done' : ''), onclick: () => ctx.go('round', {}) }, h('span', { class: 'round-btn big' }, icon(done ? 'check' : 'play')), h('small', {}, done ? 'DONE' : 'PRACTICE'))));

  if (opts.sheet) showSheet(root, ctx, opts.sheet);
  else if (opts.dayDone) showDaySheet(root);
}

/** Bấm luyện khi đã đủ round trong ngày. */
function showDaySheet(root) {
  const wrap = h('div', { class: 'sheet-wrap' },
    h('div', { class: 'backdrop', onclick: () => wrap.remove() }),
    h('div', { class: 'sheet' },
      h('div', { class: 'grab' }), h('div', { class: 'day-badge' }, icon('check')),
      h('h2', {}, 'You’re done for today!'),
      h('p', { class: 'day-note' }, `You finished all ${DAILY_ROUNDS} rounds. New rounds open tomorrow.`),
      h('button', { class: 'btn primary', onclick: () => wrap.remove() }, 'OK')));
  root.append(wrap);
}

function showSheet(root, ctx, s) {
  const done = store.dayDone();
  const close = () => wrap.remove();
  const row = (name, ic, r, unit) => h('div', { class: 'srow2' },
    h('span', { class: 'sic' }, icon(ic)),
    h('div', {}, h('b', {}, name), h('span', {}, `${r.filter(Boolean).length}/${r.length} ${unit}`)),
    h('span', { class: 'tick' }, icon('check')));
  const wrap = h('div', { class: 'sheet-wrap' },
    h('div', { class: 'backdrop', onclick: close }),
    h('div', { class: 'sheet' },
      h('div', { class: 'grab' }),
      done ? h('div', { class: 'day-badge' }, icon('check')) : null,
      h('h2', {}, done ? 'You’re done for today!' : `Round ${s.round} of ${DAILY_ROUNDS} complete`),
      done ? h('p', { class: 'day-note' }, `You finished all ${DAILY_ROUNDS} rounds. Come back tomorrow. Your last round:`) : null,
      row('Listen', 'speaker', s.hear, 'correct'), row('Words', 'wave', s.word, 'clear'), row('Sentences', 'mic', s.echo, 'clear'),
      ...(done ? [h('button', { class: 'btn primary', onclick: close }, 'OK')] : [
        h('button', { class: 'btn primary', onclick: () => ctx.go('round', { soundId: s.soundId }) }, 'Next round'),
        h('button', { class: 'btn ghost', onclick: () => ctx.go('round', { plan: s.plan }) }, 'Try again')])));
  root.append(wrap);
}
