import { $, h } from './dom.js';
import { loadData } from './content.js';
import { renderHome } from './home.js';
import { startRound } from './round.js';
import { cancelListen, releaseMic, stopSpeak, asrSupported, dbg } from './speech.js';

const root = $('#app');
const ctx = {
  data: null,
  session: { rounds: 0 },
  go(screen, arg) {
    if (screen === 'home') releaseMic(); else cancelListen();
    stopSpeak();
    window.scrollTo(0, 0);
    if (screen === 'home') renderHome(root, ctx, arg);
    else startRound(root, ctx, arg);
  },
};

(async function init() {
  try {
    ctx.data = await loadData();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'err' }, 'Could not load the lesson data. Check your connection and reload. (' + e.message + ')'));
    return;
  }
  if (!asrSupported) {
    root.before(h('div', { class: 'banner' }, 'This browser does not support speech recognition. Open the app in Safari on iPhone.'));
  } else if (!window.isSecureContext) {
    root.before(h('div', { class: 'banner' }, 'This page is not on HTTPS, so the microphone will be blocked.'));
  }
  dbg(`Started ${new Date().toISOString().slice(0, 10)} · scoring v2, mic v3. ` + navigator.userAgent.slice(0, 80));
  ctx.go('home');
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* không sao */ });
  }
})();
