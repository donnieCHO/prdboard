// Firebase 초기화와 공용 함수. 설정값이 없으면 enabled=false로 두고, 화면은 읽기 전용으로 동작합니다.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit,
  onSnapshot, writeBatch, serverTimestamp, getCountFromServer, getDocs, addDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js?v=bf85eb44";

export const enabled = !!(firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("YOUR"));
export let auth = null, db = null;
if (enabled) {
  // 관리자 화면은 이름이 다른 앱으로 띄워 로그인 상태를 방문자 화면(익명 로그인)과 분리한다.
  // 같은 브라우저에서 관리자로 로그인해도 방문자의 좋아요·작성자 확인·보낸 요청이 유지된다.
  const app = window.FB_APP_NAME ? initializeApp(firebaseConfig, window.FB_APP_NAME) : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

/** 방문자용: 익명 로그인까지 마친 사용자를 돌려줍니다. */
export function anonUser() {
  return new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, u => {
      if (u) { off(); resolve(u); }
      else signInAnonymously(auth).catch(err => { off(); reject(err); });
    });
  });
}

export const P = {
  prd: id => doc(db, "prds", id),
  secret: id => doc(db, "secrets", id),
  key: (id, uid) => doc(db, "prds", id, "authorKeys", uid),
  like: (id, uid) => doc(db, "prds", id, "likes", uid),
  likes: id => collection(db, "prds", id, "likes"),
  comments: id => collection(db, "prds", id, "comments"),
  comment: (id, cid) => doc(db, "prds", id, "comments", cid),
  apps: id => collection(db, "prds", id, "applications"),
  app: (id, uid) => doc(db, "prds", id, "applications", uid),
  admin: uid => doc(db, "admins", uid),
  logs: () => collection(db, "adminLogs"),
  config: () => doc(db, "config", "site"),
  notice: () => doc(db, "config", "notice"),
  requests: () => collection(db, "requests"),
  request: id => doc(db, "requests", id),
};

export const isDenied = e => e && (e.code === "permission-denied" || /permission/i.test(e.message || ""));

export {
  onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut,
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit,
  onSnapshot, writeBatch, serverTimestamp, getCountFromServer, getDocs, addDoc
};
