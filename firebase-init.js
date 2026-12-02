// firebase-init.js - Configuración centralizada de Firebase
import "./repdimar-red.js?v=actualiza1";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc as getDocRaw,
  getDocFromServer as getDocFromServerRaw,
  getDocs as getDocsRaw,
  getDocsFromServer as getDocsFromServerRaw,
  setDoc as setDocRaw,
  updateDoc as updateDocRaw,
  addDoc as addDocRaw,
  deleteDoc as deleteDocRaw,
  deleteField,
  query,
  orderBy,
  where,
  collectionGroup,
  onSnapshot as onSnapshotRaw,
  serverTimestamp,
  Timestamp,
  waitForPendingWrites,
} from "https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js";
import {
  getStorage,
  ref as storageRefRaw,
  uploadBytes as uploadBytesRaw,
  getDownloadURL as getDownloadURLRaw,
  listAll as listAllRaw,
  deleteObject as deleteObjectRaw,
} from "https://www.gstatic.com/firebasejs/10.9.0/firebase-storage.js";
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  fetchSignInMethodsForEmail,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from "https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js";
import { assertPuedeMoverDatos, estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";

const firebaseConfig = {
  apiKey: "AIzaSyCsRJa2pAdQY-0enY2uOqV-M-VahoDD-Xk",
  authDomain: "repdimarcol.firebaseapp.com",
  projectId: "repdimarcol",
  /** Mismo bucket que en Firebase Console → Storage (repdimarcol). */
  storageBucket: "repdimarcol.firebasestorage.app",
  messagingSenderId: "304585060744",
  appId: "1:304585060744:web:8b6b333969321809cd4a3d",
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
/** Rutas de archivo relativas a este bucket (p. ej. `operators/{id}/perfil_….jpg` en usuarios.js). */
const storage = getStorage(app);

/** Id. del bucket de Storage (para diagnósticos o reglas). */
export const STORAGE_BUCKET_ID = firebaseConfig.storageBucket;
const auth = getAuth(app);

void setPersistence(auth, browserLocalPersistence).catch((err) => {
  try {
    if (localStorage.getItem("repdimar-debug") === "1") {
      console.warn("Firebase Auth: persistencia local no disponible", err);
    }
  } catch (_) {
    /* sin storage */
  }
});

/** En Online lee el servidor. Si la red falla, usa la copia local de esta sesión. */
async function leerActualizado(desdeServidor, desdeCache, args) {
  assertPuedeMoverDatos("lectura");
  try {
    return await desdeServidor(...args);
  } catch (e) {
    console.warn("Lectura del servidor no disponible, se usa la copia local.", e?.code || e?.message || e);
    return desdeCache(...args);
  }
}

/** Lecturas / escrituras / Storage: bloqueadas en modo Offline. */
async function getDoc(...args) {
  return leerActualizado(getDocFromServerRaw, getDocRaw, args);
}
async function getDocFromServer(...args) {
  assertPuedeMoverDatos("lectura");
  return getDocFromServerRaw(...args);
}
async function getDocs(...args) {
  return leerActualizado(getDocsFromServerRaw, getDocsRaw, args);
}
async function getDocsFromServer(...args) {
  assertPuedeMoverDatos("lectura");
  return getDocsFromServerRaw(...args);
}
async function setDoc(...args) {
  assertPuedeMoverDatos("escritura");
  return setDocRaw(...args);
}
async function updateDoc(...args) {
  assertPuedeMoverDatos("escritura");
  return updateDocRaw(...args);
}
async function addDoc(...args) {
  assertPuedeMoverDatos("escritura");
  return addDocRaw(...args);
}
async function deleteDoc(...args) {
  assertPuedeMoverDatos("escritura");
  return deleteDocRaw(...args);
}
async function uploadBytes(...args) {
  assertPuedeMoverDatos("subida");
  return uploadBytesRaw(...args);
}
async function getDownloadURL(...args) {
  assertPuedeMoverDatos("descarga");
  return getDownloadURLRaw(...args);
}
function storageRef(...args) {
  return storageRefRaw(...args);
}
async function listAll(...args) {
  assertPuedeMoverDatos("lectura");
  return listAllRaw(...args);
}
async function deleteObject(...args) {
  assertPuedeMoverDatos("escritura");
  return deleteObjectRaw(...args);
}

/** Último snapshot recibido en Offline, para pintarlo al volver Online. */
const rejuegosOnline = new Set();
let rejuegoOnlineListo = false;

function asegurarRejuegoOnline() {
  if (rejuegoOnlineListo || typeof window === "undefined") return;
  rejuegoOnlineListo = true;
  window.addEventListener("repdimar-online-change", () => {
    if (!estaRepdimarOnline()) return;
    for (const item of rejuegosOnline) {
      if (!item.last) continue;
      try {
        item.fn(...item.last);
      } catch (e) {
        console.error(e);
      }
    }
  });
}

/**
 * onSnapshot: en Offline no dispara el callback de datos (congela el flujo en vivo).
 * Al volver Online se vuelve a entregar el último snapshot ya recibido.
 */
function onSnapshot(refOrQuery, ...rest) {
  asegurarRejuegoOnline();
  const soltar = [];
  const wrap = (fn) => {
    if (typeof fn !== "function") return fn;
    const item = { fn, last: null };
    rejuegosOnline.add(item);
    soltar.push(item);
    return (...cbArgs) => {
      item.last = cbArgs;
      if (!estaRepdimarOnline()) return;
      return fn(...cbArgs);
    };
  };

  let unsub = () => {};
  if (rest.length === 0) unsub = onSnapshotRaw(refOrQuery);
  else if (typeof rest[0] === "object" && rest[0] != null && !Array.isArray(rest[0])) {
    const [options, next, error, complete] = rest;
    unsub = onSnapshotRaw(refOrQuery, options, wrap(next), error, complete);
  } else {
    const [next, error, complete] = rest;
    unsub = onSnapshotRaw(refOrQuery, wrap(next), error, complete);
  }
  return () => {
    for (const item of soltar) rejuegosOnline.delete(item);
    unsub();
  };
}

export {
  app,
  db,
  storage,
  storageRef,
  uploadBytes,
  getDownloadURL,
  listAll,
  deleteObject,
  auth,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  fetchSignInMethodsForEmail,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  deleteField,
  query,
  orderBy,
  where,
  collectionGroup,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  waitForPendingWrites,
};
