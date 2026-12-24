// Lớp mỏng quanh Firebase: đăng nhập Google và một tài liệu users/{uid} cho mỗi tài khoản.
// Cấu hình dưới đây chỉ để nhận diện project, không phải khoá bí mật. Dữ liệu được bảo vệ bằng Firestore rules.
const CONFIG = {
  apiKey: 'AIzaSyBU90eTG0-MWdZWznuAVKuNFZgl2nF5SN4',
  authDomain: 'shadowing-7ec92.firebaseapp.com',
  projectId: 'shadowing-7ec92',
  appId: '1:907517856632:web:be9b968dea415d694a568d',
};
let F, auth, db;

/** Nạp thư viện trước, để lúc bấm nút thì cửa sổ đăng nhập mở được ngay (Safari chặn popup mở trễ). */
export async function init(onUser) {
  F = await import('./vendor/firebase.js'); // bản firebase 13.5.1, đóng gói sẵn trong repo
  const app = F.initializeApp(CONFIG);
  auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence], popupRedirectResolver: F.browserPopupRedirectResolver });
  db = F.getFirestore(app);
  F.onAuthStateChanged(auth, u => onUser(u && { uid: u.uid, email: u.email || 'your Google account' }));
}
export const signIn = () => {
  const p = new F.GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return F.signInWithPopup(auth, p);
};
export const signOut = () => F.signOut(auth);

/** Đọc bản trên mạng, đưa cho fn; fn trả về chuỗi mới để ghi, hoặc null nếu không cần ghi. */
export function transact(uid, fn) {
  const ref = F.doc(db, 'users', uid);
  return F.runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const next = fn(snap.exists() ? snap.data().data : null);
    if (next != null) tx.set(ref, { data: next, updated: Date.now() });
  });
}
