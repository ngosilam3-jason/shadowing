import { $, h } from './dom.js';
import { VERSION } from './version.js';
import { loadData } from './content.js';
import { store } from './store.js';
import { renderHome, renderSettings } from './home.js';
import { startDialogue } from './dialogue.js';
import { startTalk, renderTalkDone, renderTalkSettings } from './talk.js';
import { getKey } from './ai.js';
import { startSync } from './sync.js';
import { startRound } from './round.js';
import { cancelListen, stopSpeak, asrSupported, dbg } from './speech.js';

const root = $('#app');
const ctx = {
  data: null,
  screen: '',
  tab: (() => { try { return localStorage.getItem('pronounce.tab') || 'sounds'; } catch (e) { return 'sounds'; } })(),
  go(screen, arg) {
    cancelListen(); stopSpeak();
    if (!arg?.keepScroll) window.scrollTo(0, 0);
    const tab = arg?.tab || { round: 'sounds', talk: 'talk', talkdone: 'talk', dialogue: 'dialogues' }[screen]; // phần nào thì về đúng tab đó
    if (tab) { ctx.tab = tab; try { localStorage.setItem('pronounce.tab', tab); } catch (e) { /* bỏ qua */ } }
    if (screen === 'dialogue' && !store.canStartDialogue(arg.id)) { screen = 'home'; arg = { dialoguesDone: true }; }
    if (screen === 'round' && store.dayDone()) { screen = 'home'; arg = { dayDone: true }; } // đủ round hôm nay
    if (screen === 'talk' && store.talkDone()) screen = 'talkdone';
    if (screen === 'talk' && !getKey() && !store.aiSkipped()) { screen = 'talksettings'; arg = { then: 'talk' }; } // hỏi khoá AI một lần
    ctx.screen = screen;
    if (screen === 'home') renderHome(root, ctx, arg);
    else if (screen === 'settings') renderSettings(root, ctx);
    else if (screen === 'dialogue') startDialogue(root, ctx, arg);
    else if (screen === 'talk') startTalk(root, ctx);
    else if (screen === 'talkdone') renderTalkDone(root, ctx);
    else if (screen === 'talksettings') renderTalkSettings(root, ctx, arg);
    else startRound(root, ctx, arg);
  },
};

const doneToday = () => `${store.roundsToday()} ${store.talksToday()} ${store.dialoguesToday().length}`;
// Mở lại app vào ngày hôm sau mà không tải lại trang: cập nhật số round của ngày mới.
let shown = '';
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { shown = doneToday(); return; }
  if (ctx.data && ctx.screen === 'home' && shown !== doneToday()) ctx.go('home');
});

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
  dbg(`Started ${new Date().toISOString().slice(0, 10)} · app ${VERSION}. ` + navigator.userAgent.slice(0, 80));
  ctx.go('home');
  startSync(() => { if (ctx.screen === 'home' && !root.querySelector('.sheet-wrap')) ctx.go('home', { keepScroll: true }); });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* không sao */ });
  }
})();
