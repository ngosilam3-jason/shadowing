// Đồng bộ tiến độ với tài khoản Google. Không đăng nhập thì app vẫn chạy bằng dữ liệu trên máy.
import * as cloud from './cloud.js';
import { store } from './store.js';
import { merge, stable, blank } from './merge.js';
import { dbg } from './speech.js';

const UID = 'pronounce.uid'; // tài khoản đã đồng bộ lần gần nhất trên máy này
export const sync = { state: 'loading', user: null, last: 0 }; // state: loading | off | out | syncing | ok | error
let watch = () => {}, changed = () => {}, running = null, again = false, timer = 0, tried = 0;
const set = s => { sync.state = s; watch(); };
const lastUid = v => { try { if (v === undefined) return localStorage.getItem(UID); localStorage.setItem(UID, v); } catch (e) { /* bỏ qua */ } return null; };

/** Mỗi lần chỉ chạy một lượt; có thay đổi trong lúc chạy thì chạy thêm lượt nữa. */
export function syncNow() {
  if (!sync.user) return Promise.resolve();
  if (running) { again = true; return running; }
  clearTimeout(timer); timer = 0; tried = Date.now();
  running = (async () => {
    set('syncing');
    try {
      do { again = false; await Promise.race([once(sync.user.uid), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 20000))]); } while (again && sync.user);
      sync.last = Date.now(); if (sync.user) set('ok');
    } catch (e) { dbg('Sync error: ' + (e.code || e.message)); if (sync.user) set('error'); }
    running = null;
  })();
  return running;
}
async function once(uid) {
  const other = lastUid() && lastUid() !== uid; // tài khoản khác: không trộn dữ liệu của hai người
  let remote;
  await cloud.transact(uid, raw => {
    remote = raw ? { ...blank(), ...JSON.parse(raw) } : null;
    const next = other ? remote || blank() : merge(store.snapshot(), remote || blank());
    return remote && stable(next) === stable(remote) ? null : stable(next);
  });
  const did = other ? store.replace(remote || blank()) : remote && store.absorb(remote);
  lastUid(uid);
  if (did) changed();
}

export async function signIn() {
  try { await cloud.signIn(); return ''; } catch (e) {
    dbg('Sign-in error: ' + (e.code || e.message));
    return { 'auth/popup-closed-by-user': 'Sign-in was cancelled.', 'auth/cancelled-popup-request': 'Sign-in was cancelled.',
      'auth/popup-blocked': 'Safari blocked the sign-in window. Tap the button again.',
      'auth/network-request-failed': 'No connection. Check your internet, then try again.' }[e.code] || `Could not sign in (${e.code || e.message}).`;
  }
}
/** Gửi nốt thay đổi trước khi thoát; dữ liệu trên máy được giữ lại. */
export async function signOut() { await syncNow(); await cloud.signOut(); }
export const onStatus = fn => { watch = fn; };

export async function startSync(onChanged) {
  changed = onChanged;
  store.onSave(() => { if (sync.user) { clearTimeout(timer); timer = setTimeout(syncNow, 2500); } });
  addEventListener('online', syncNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden ? timer : sync.state === 'error' || Date.now() - tried > 15000) syncNow(); });
  try {
    await cloud.init(user => { sync.user = user; if (user) syncNow(); else set('out'); });
  } catch (e) { dbg('Sync unavailable: ' + (e.code || e.message)); set('off'); }
}
