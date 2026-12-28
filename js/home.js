import { h, icon, toast } from './dom.js';
import { VERSION } from './version.js';
import { getKey } from './ai.js';
import { store, DAILY_ROUNDS, DAILY_TALKS, DAILY_DIALOGUES } from './store.js';
import { sync, syncNow, signIn, signOut, onStatus } from './sync.js';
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

function accountCard() {
  const box = h('div', { class: 'card account' });
  const draw = () => {
    const { user, state, last } = sync;
    const status = { syncing: 'Syncing…', error: 'Not synced yet. Your progress is safe on this device.' }[state]
      || `Progress saved at ${new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    box.replaceChildren(...(user ? [
      h('b', { class: 'mail' }, user.email), h('span', { class: 'status ' + state }, status),
      h('div', { class: 'acc-btns' },
        h('button', { class: 'btn-s', type: 'button', disabled: state === 'syncing', onclick: syncNow }, 'Sync now'),
        h('button', { class: 'btn-s', type: 'button', onclick: async () => { await signOut(); toast('Signed out. Your progress stays on this device.'); } }, 'Sign out')),
    ] : [
      h('b', {}, 'Keep your progress safe'),
      h('span', {}, state === 'off' ? 'Sign-in is not available now. Check your connection and reload.' : 'Sign in to use the same progress on your phone and laptop.'),
      state === 'off' ? '' : h('button', { class: 'btn signin', type: 'button', disabled: state === 'loading', onclick: async () => { const err = await signIn(); if (err) toast(err); } }, 'Sign in with Google'),
    ]));
  };
  onStatus(draw); draw();
  return box;
}

/** Ngọn lửa và số ngày luyện liên tiếp. Sáng khi hôm nay đã luyện, xám khi chưa. */
function streakBadge() {
  const { n, today } = store.streak(), days = `${n} day${n === 1 ? '' : 's'}`;
  const note = today ? `${days} in a row. Come back tomorrow to keep it going.` : n ? `${days} in a row. Finish one activity today to keep it.` : 'Finish one activity today to start your streak.';
  return h('button', { class: 'streak' + (today ? ' on' : ''), type: 'button', 'aria-label': `Streak: ${note}`, onclick: () => toast(note) }, icon('flame'), h('b', {}, String(n)));
}

/** Thẻ luyện trong ngày: tiêu đề, chấm tiến độ, nút bắt đầu. */
const card = (cls, title, sub, n, max, action, extra, over) => h('div', { class: 'card act ' + cls },
  h('div', { class: 'act-top' },
    h('div', { class: 'act-text' }, over ? h('small', {}, over) : null, h('b', {}, title), h('span', {}, sub)),
    h('div', { class: 'day-dots', role: 'img', 'aria-label': `${n} of ${max} done today` }, Array.from({ length: max }, (_, i) => h('i', { class: i < n ? 'on' : '' })))),
  action, extra);

function soundsTab(ctx) {
  const { rows, content } = ctx.data;
  const st = store.sounds();
  const lv = id => levelOf(st[id]?.h);
  const score = overallScore(st), fix = pickFix(ctx), rounds = Math.min(store.roundsToday(), DAILY_ROUNDS);
  const grid = h('div', { class: 'grid' }, rows.flat().map(id => {
    const has = !!content[id];
    return h('button', {
      class: `cell lv-${lv(id)}${has ? '' : ' off'}`, type: 'button', 'aria-label': `Sound ${id}`,
      onclick: () => has ? ctx.go('round', { soundId: id }) : toast(`No lessons for /${id}/ yet.`),
    }, id);
  }));
  return [
    h('div', { class: 'scorerow' }, h('div', { class: 'score' + (score == null ? ' none' : '') }, score == null ? '–' : String(score)), spark(store.history())),
    h('div', { class: 'scorelabel' }, scoreLabel(score)),
    card('sound' + (store.dayDone() ? ' done' : ''), 'Sound practice',
      store.dayDone() ? 'Done for today. See you tomorrow.' : fix ? `${fix.title}: /${fix.id}/ · ${content[fix.id].eg.replace(' · ', ', ')}` : 'Every sound is clear. Pick any sound to review.',
      rounds, DAILY_ROUNDS,
      h('button', { class: 'btn start-sound', type: 'button', onclick: () => ctx.go('round', {}) }, store.dayDone() ? 'Done for today' : `Start round ${rounds + 1} of ${DAILY_ROUNDS}`)),
    h('h2', { class: 'sec' }, 'All sounds'), grid,
    h('div', { class: 'legend' }, ['weak', 'almost', 'clear', 'none'].map(k => h('span', {}, h('i', { class: 'dot lv-' + k }), LEVEL_NAME[k]))),
  ];
}

function talkTab(ctx) {
  const done = store.talkDone(), n = Math.min(store.talksToday(), DAILY_TALKS), left = DAILY_TALKS - n, items = store.talkItems();
  const tips = [...new Set(items.map(x => x.tip).filter(Boolean))];
  return [
    card('talkcard' + (done ? ' done' : ''), done ? 'Done for today' : n ? `${left} question${left > 1 ? 's' : ''} left today` : `${DAILY_TALKS} questions for today`,
      done ? 'New questions open tomorrow.' : 'Answer everyday questions clearly.', n, DAILY_TALKS,
      done ? null : h('button', { class: 'btn start-talk', type: 'button', onclick: () => ctx.go('talk') }, n ? `Continue with question ${n + 1}` : `Start ${DAILY_TALKS} questions`),
      getKey() ? null : h('button', { class: 'ailink', type: 'button', onclick: () => ctx.go('talksettings') }, 'Connect AI for feedback')),
    ...(tips.length ? [h('h2', { class: 'sec' }, 'Remember from today'), h('div', { class: 'card notes' }, tips.map(t => h('b', {}, t)))] : []),
    ...(items.length ? [h('h2', { class: 'sec' }, 'Your answers, improved'), h('div', { class: 'tcard' }, items.map(x => h('div', { class: 'fixrow' }, h('span', {}, x.q), h('b', {}, x.a))))] : []),
  ];
}

const TOPICS = ['All', 'Daily', 'Work', 'Travel', 'Social'];
/** Bài gợi ý: chưa luyện (theo thứ tự danh sách) trước, rồi tới bài luyện lâu nhất. */
export function nextDialogue(ctx) {
  const today = store.dialoguesToday();
  const t = d => (today.includes(d.id) ? 9e15 : store.dialogueResult(d.id)?.t || 0);
  return ctx.data.dialogues.reduce((m, d) => (t(d) < t(m) ? d : m));
}
function dialoguesTab(ctx) {
  const n = Math.min(store.dialoguesToday().length, DAILY_DIALOGUES), done = store.dialoguesDone(), next = nextDialogue(ctx);
  const list = h('div', { class: 'dlist' });
  const chips = TOPICS.map(t => h('button', { class: 'chip', type: 'button', onclick: () => { ctx.topic = t; draw(); } }, t));
  const draw = () => {
    const topic = ctx.topic || 'All';
    chips.forEach(c => c.setAttribute('aria-pressed', String(c.textContent === topic)));
    list.replaceChildren(...ctx.data.dialogues.filter(d => topic === 'All' || d.topic === topic).map(d =>
      h('button', { class: 'drow', type: 'button', dataset: { id: d.id }, onclick: () => ctx.go('dialogue', { id: d.id }) },
        h('span', { class: 'dname' }, h('b', {}, d.title), h('span', {}, d.topic)),
        store.dialogueResult(d.id) ? h('span', { class: 'dtick', role: 'img', 'aria-label': 'Done' }, icon('check')) : null, icon('next', 'dnext'))));
  };
  draw();
  return [
    done ? card('dlgcard done', 'Done for today', 'New dialogues open tomorrow. You can still repeat today’s dialogues.', n, DAILY_DIALOGUES)
      : card('dlgcard', next.title, next.scene, n, DAILY_DIALOGUES,
        h('button', { class: 'btn start-dialogue', type: 'button', onclick: () => ctx.go('dialogue', { id: next.id }) }, `Start dialogue ${n + 1} of ${DAILY_DIALOGUES}`), null, 'Next dialogue'),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Topic' }, chips), list,
  ];
}

const TABS = { sounds: ['Sounds', 'wave', soundsTab], talk: ['Quick Talk', 'mic', talkTab], dialogues: ['Dialogues', 'chat', dialoguesTab] };
export function renderHome(root, ctx, opts = {}) {
  const tab = TABS[ctx.tab] ? ctx.tab : 'sounds', [name, , body] = TABS[tab];
  root.replaceChildren(h('div', { class: 'home', dataset: { tab } },
    h('div', { class: 'headrow' }, h('h1', {}, name, h('span', { class: 'ver' }, VERSION.split(' ')[0])), streakBadge(),
      h('button', { class: 'gear', type: 'button', 'aria-label': 'Settings', onclick: () => ctx.go('settings') }, icon('sliders'))),
    body(ctx),
    h('nav', { class: 'tabbar', 'aria-label': 'Main' }, h('div', {}, Object.entries(TABS).map(([id, [label, ic]]) =>
      h('button', { type: 'button', dataset: { to: id }, 'aria-current': id === tab ? 'page' : null, onclick: () => ctx.go('home', { tab: id }) }, icon(ic), label))))));

  if (opts.sheet) showSheet(root, ctx, opts.sheet);
  else if (opts.dayDone) showDaySheet(root, `You finished all ${DAILY_ROUNDS} rounds. New rounds open tomorrow.`);
  else if (opts.dialoguesDone) showDaySheet(root, `You finished ${DAILY_DIALOGUES} dialogues. New ones open tomorrow. You can still repeat today’s dialogues.`);
}

export function renderSettings(root, ctx) {
  const row = (title, sub, ...actions) => h('div', { class: 'setrow' }, h('div', {}, h('b', {}, title), sub ? h('span', {}, sub) : null), actions);
  const pre = h('pre', { hidden: true });
  root.replaceChildren(h('div', { class: 'home settings' },
    h('div', { class: 'sethead' }, h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => ctx.go('home') }, '✕'), h('h1', {}, 'Settings')),
    h('h2', { class: 'sec' }, 'Account'), accountCard(),
    h('h2', { class: 'sec' }, 'Voice'), voicePicker(),
    h('h2', { class: 'sec' }, 'More'),
    h('div', { class: 'card setcard' },
      row('AI feedback', getKey() ? 'Connected' : 'Not connected yet',
        h('button', { class: 'btn-s ailink', type: 'button', onclick: () => ctx.go('talksettings', { back: 'settings' }) }, getKey() ? 'Change key' : 'Connect')),
      row('Technical log', 'For fixing problems', h('button', { class: 'btn-s copylog', type: 'button', onclick: async () => {
        logVoices(); const txt = getLog() || '(empty)';
        pre.textContent = txt; pre.hidden = false;
        try { await navigator.clipboard.writeText(txt); toast('Log copied'); } catch (e) { toast('Select and copy it manually'); }
      } }, 'Copy')),
      row('Reset progress', 'Clears scores on all your devices', h('button', { class: 'btn-s danger', type: 'button', onclick: () => {
        if (confirm('Delete all scores and progress?')) { store.reset(); toast('Progress was reset'); }
      } }, 'Reset'))),
    pre, h('p', { class: 'setver' }, VERSION)));
}

/** Bấm luyện khi đã đủ round trong ngày. */
function showDaySheet(root, note) {
  const wrap = h('div', { class: 'sheet-wrap' },
    h('div', { class: 'backdrop', onclick: () => wrap.remove() }),
    h('div', { class: 'sheet' },
      h('div', { class: 'grab' }), h('div', { class: 'day-badge' }, icon('check')),
      h('h2', {}, 'You’re done for today!'),
      h('p', { class: 'day-note' }, note),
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
