import { $, h } from './dom.js';
import { loadData } from './content.js';
import { renderHome } from './home.js';
import { startRound } from './round.js';
import { cancelListen, stopSpeak, asrSupported, dbg } from './speech.js';

const root = $('#app');
const ctx = {
  data: null,
  session: { rounds: 0 },
  go(screen, arg) {
    cancelListen(); stopSpeak();
    window.scrollTo(0, 0);
    if (screen === 'home') renderHome(root, ctx, arg);
    else startRound(root, ctx, arg);
  },
};

(async function init() {
  try {
    ctx.data = await loadData();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'err' }, 'Không tải được dữ liệu bài học. Kiểm tra kết nối rồi tải lại trang. (' + e.message + ')'));
    return;
  }
  if (!asrSupported) {
    root.before(h('div', { class: 'banner' }, 'Trình duyệt này không hỗ trợ nhận dạng giọng nói. Hãy mở bằng Safari trên iPhone.'));
  } else if (!window.isSecureContext) {
    root.before(h('div', { class: 'banner' }, 'Trang chưa chạy trên HTTPS nên micro sẽ bị chặn.'));
  }
  dbg('Khởi động. ' + navigator.userAgent.slice(0, 80));
  ctx.go('home');
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* không sao */ });
  }
})();
