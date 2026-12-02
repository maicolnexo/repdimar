/**
 * Diagnóstico de Firestore — desactivado en producción.
 * Activar solo en desarrollo: localStorage.repdimar-debug = "1" y ?diagnostico=1
 */
import { db, collection, getDocs, auth } from "./firebase-init.js?v=actualiza2";

function permitido() {
  try {
    const q = /(?:^|[?&])diagnostico=1(?:&|$)/.test(String(location.search || ""));
    const flag = localStorage.getItem("repdimar-debug") === "1";
    const local =
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1" ||
      location.protocol === "file:";
    return q && flag && (local || location.protocol !== "https:");
  } catch {
    return false;
  }
}

async function diagnosticar() {
  if (!permitido()) return;
  if (!auth.currentUser) {
    console.warn("[diagnostico] Inicia sesión primero.");
    return;
  }
  console.info("[diagnostico] comprobando colecciones (modo debug)…");
  for (const nombre of ["bodega", "ingresos_material"]) {
    try {
      const snap = await getDocs(collection(db, nombre));
      console.info(`[diagnostico] ${nombre}: ${snap.size} docs`);
    } catch (e) {
      console.warn(`[diagnostico] ${nombre}:`, e?.code || e?.message || e);
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void diagnosticar());
} else {
  void diagnosticar();
}
