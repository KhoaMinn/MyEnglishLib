// Module hooks cho test chạy trong Node: thay các import Firebase CDN (https://www.gstatic.com/...)
// bằng bản stub rỗng để nạp được js/core/storage.js, sync.js, auth-free module mà không cần mạng.
// Dùng: register(new URL('./helpers/firebase-stub-loader.mjs', import.meta.url)) TRƯỚC khi import.
const STUB = `
export const initializeApp = () => ({});
export const getAuth = () => ({ currentUser: null });
export class GoogleAuthProvider {}
export const signInWithPopup = async () => {};
export const signOut = async () => {};
export const onAuthStateChanged = () => () => {};
export const getFirestore = () => ({});
export const doc = (...a) => a.join('/');
export const getDoc = async () => ({ exists: () => false, data: () => null });
export const setDoc = async () => {};
`;

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('https://www.gstatic.com/')) return { url: 'stub:firebase', shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url === 'stub:firebase') return { format: 'module', source: STUB, shortCircuit: true };
  return next(url, context);
}
