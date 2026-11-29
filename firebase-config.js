// firebase-config.js — RTDB user/* ; contraseña solo como PBKDF2 (salt + hash), nunca en claro
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore.js";
import { getDatabase, ref, set } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";
import { hashPasswordForStorage, PASSWORD_KDF_LABEL } from "./password-hash.js";

const firebaseConfig = {
  apiKey: "AIzaSyCsRJa2pAdQY-0enY2uOqV-M-VahoDD-Xk",
  authDomain: "repdimarcol.firebaseapp.com",
  projectId: "repdimarcol",
  storageBucket: "repdimarcol.firebasestorage.app",
  messagingSenderId: "304585060744",
  appId: "1:304585060744:web:8b6b333969321809cd4a3d",
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const database = getDatabase(app);
export { db, database };

function initSubmit() {
  const submit = document.getElementById("submit");
  if (!submit) return;

  submit.addEventListener("click", async (e) => {
    e.preventDefault();
    const username = String(document.getElementById("username")?.value ?? "").trim();
    const email = String(document.getElementById("email")?.value ?? "").trim();
    const phone = String(document.getElementById("phone")?.value ?? "").trim();
    const plain = String(document.getElementById("password")?.value ?? "");

    if (!username) {
      alert("Indica un nombre de usuario.");
      return;
    }

    try {
      const { saltHex, hashHex } = await hashPasswordForStorage(plain);

      /** @type {Record<string, unknown>} */
      const payload = {
        username,
        email,
        phone,
        passwordSalt: saltHex,
        passwordHash: hashHex,
        passwordKdf: PASSWORD_KDF_LABEL,
        passwordActualizadoEn: Date.now(),
      };

      const uploadInput = document.getElementById("upload-file");
      if (uploadInput && "value" in uploadInput && String(uploadInput.value || "").trim()) {
        payload.uploadFile = String(uploadInput.value).trim();
      }

      await set(ref(database, `user/${username}`), payload);

      alert(
        "Datos guardados. La contraseña se almacena solo como hash (PBKDF2), no en texto plano."
      );
    } catch (err) {
      console.error(err);
      alert(err?.message || String(err));
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSubmit);
} else {
  initSubmit();
}
