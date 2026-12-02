/**
 * LEGADO — formulario de ayuda1.
 * El Realtime Database queda cerrado (database.rules.json: denegado).
 * No se escriben contraseñas ni perfiles por esta vía.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore.js";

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
export { db };

function initSubmit() {
  const submit = document.getElementById("submit");
  if (!submit) return;
  submit.addEventListener("click", (e) => {
    e.preventDefault();
    alert(
      "Este formulario de registro legado está desactivado por seguridad. Usa Usuarios / portal de acceso con Firebase Authentication."
    );
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSubmit);
} else {
  initSubmit();
}
