import { h, icon, toast } from './dom.js';
import { store } from './store.js';
import { levelOf, accuracy, overallScore, scoreLabel } from './score.js';
import { getLog } from './speech.js';

const LEVEL_NAME = { weak: 'Yếu', almost: 'Gần được', clear: 'Rõ', none: 'Chưa đo' };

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

/** Âm nên luyện tiếp: yếu nhất → chưa đo → null (đã rõ hết). */
export function pickFix(ctx) {
  const st = store.sounds();
  const ids = Object.keys(ctx.data.content);
  const weak = ids.filter(id => ['weak', 'almost'].includes(levelOf(st[id]?.h)))
    .sort((a, b) => accuracy(st[a].h) - accuracy(st[b].h));
  if (weak.length) return { id: weak[0], fresh: false };
  const fresh = ids.find(id => levelOf(st[id]?.h) === 'none');
  return fresh ? { id: fresh, fresh: true } : null;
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
        h('b', {}, fix.fresh ? 'Bắt đầu với' : 'Sửa tiếp'),
        h('span', {}, content[fix.id].eg)),
      h('button', { class: 'round-btn', 'aria-label': 'Luyện âm này', onclick: () => ctx.go('round', { soundId: fix.id }) }, icon('mic')))
    : h('div', { class: 'card fix' }, h('div', { class: 'fix-text' }, h('b', {}, 'Tuyệt vời!'), h('span', {}, 'Mọi âm đã luyện đều rõ. Chọn một âm bất kỳ để ôn.')));

  const grid = h('div', { class: 'grid' }, rows.flat().map(id => {
    const has = !!content[id];
    return h('button', {
      class: `cell lv-${lv(id)}${has ? '' : ' off'}`, type: 'button', 'aria-label': `Âm ${id}`,
      onclick: () => has ? ctx.go('round', { soundId: id }) : toast(`Chưa có bài luyện cho âm /${id}/.`),
    }, id);
  }));

  const legend = h('div', { class: 'legend' }, ['weak', 'almost', 'clear', 'none'].map(k =>
    h('span', {}, h('i', { class: 'dot lv-' + k }), LEVEL_NAME[k])));

  const dbg = h('details', { class: 'dbg' },
    h('summary', {}, 'Nhật ký kỹ thuật'),
    h('pre', {}, ''),
    h('div', { class: 'dbg-btns' },
      h('button', { class: 'btn-s', onclick: async () => {
        const txt = getLog() || '(trống)';
        dbg.querySelector('pre').textContent = txt;
        try { await navigator.clipboard.writeText(txt); toast('Đã sao chép nhật ký'); } catch (e) { toast('Chọn và sao chép thủ công'); }
      } }, 'Hiện và sao chép'),
      h('button', { class: 'btn-s danger', onclick: () => { if (confirm('Xoá toàn bộ điểm và tiến độ?')) { store.reset(); ctx.go('home'); } } }, 'Xoá tiến độ')));

  root.replaceChildren(h('div', { class: 'home' },
    h('h1', {}, 'Phát âm'),
    h('div', { class: 'eyebrow' }, 'ĐIỂM CỦA BẠN'),
    h('div', { class: 'scorerow' },
      h('div', { class: 'score' + (score == null ? ' none' : '') }, score == null ? '–' : String(score)),
      spark(store.history())),
    h('div', { class: 'scorelabel' }, scoreLabel(score)),
    fixCard,
    h('div', { class: 'eyebrow' }, 'TẤT CẢ ÂM'),
    grid, legend, dbg,
    h('button', { class: 'fab', onclick: () => ctx.go('round', {}) }, h('span', { class: 'round-btn big' }, icon('play')), h('small', {}, 'LUYỆN'))));

  if (opts.sheet) showSheet(root, ctx, opts.sheet);
}

function showSheet(root, ctx, s) {
  const close = () => wrap.remove();
  const row = (name, ic, r) => h('div', { class: 'srow2' },
    h('span', { class: 'sic' }, icon(ic)),
    h('div', {}, h('b', {}, name), h('span', {}, `${r.filter(Boolean).length}/${r.length} ${name === 'Nghe' ? 'đúng' : 'rõ'}`)),
    h('span', { class: 'tick' }, icon('check')));
  const wrap = h('div', { class: 'sheet-wrap' },
    h('div', { class: 'backdrop', onclick: close }),
    h('div', { class: 'sheet' },
      h('div', { class: 'grab' }),
      h('h2', {}, `Xong lượt ${s.round}`),
      row('Nghe', 'speaker', s.hear), row('Phát âm từ', 'wave', s.word), row('Nhắc lại câu', 'mic', s.echo),
      h('button', { class: 'btn primary', onclick: () => ctx.go('round', { soundId: s.soundId }) }, 'Lượt tiếp theo'),
      h('button', { class: 'btn ghost', onclick: () => ctx.go('round', { plan: s.plan }) }, 'Làm lại lượt này')));
  root.append(wrap);
}
