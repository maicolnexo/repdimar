// Listeners en tiempo real para el panel administrativo (app móvil → Firestore → web)
import { db, collection, collectionGroup, onSnapshot } from "./firebase-init.js?v=actualiza2";
import {
  estaRepdimarOnline,
  REPDIMAR_ONLINE_EVENT,
} from "./repdimar-online.js?v=actualiza1";

/**
 * Escucha cambios en todas las rutas de datos que usa REPDIMAR.
 * Cada vez que la app (u otro cliente) escribe en Firestore, se dispara el callback.
 * En modo Offline no se ejecuta (congelado).
 *
 * @param {() => void | Promise<void>} onActualizar — Vuelve a leer y pintar la UI
 * @param {{ debounceMs?: number }} [opciones]
 * @returns {() => void} Cancelar suscripciones (p. ej. al salir de la página)
 */
export function suscribirFirestoreAdministracion(onActualizar, opciones = {}) {
  const debounceMs = opciones.debounceMs ?? 120;
  let timer = null;
  const unsubs = [];

  const ejecutar = () => {
    if (!estaRepdimarOnline()) return;
    try {
      const r = onActualizar();
      if (r && typeof r.then === "function") {
        r.catch((e) => {
          if (e?.name === "RepdimarOfflineError") return;
          console.error(e);
        });
      }
    } catch (e) {
      if (e?.name === "RepdimarOfflineError") return;
      console.error("firestore-tiempo-real callback:", e);
    }
  };

  const programar = () => {
    if (!estaRepdimarOnline()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      ejecutar();
    }, debounceMs);
  };

  const onOnlineChange = (ev) => {
    if (ev?.detail?.online) programar();
  };
  window.addEventListener(REPDIMAR_ONLINE_EVENT, onOnlineChange);

  const escuchar = (ref, etiqueta) => {
    try {
      unsubs.push(
        onSnapshot(
          ref,
          programar,
          (err) => console.warn(`Listener ${etiqueta}:`, err?.code || err?.message || err)
        )
      );
    } catch (e) {
      console.warn(`Listener ${etiqueta}:`, e);
    }
  };

  escuchar(collection(db, "categorias"), "categorias");
  for (const nombre of ["estadisticas", "Estadisticas"]) {
    escuchar(collectionGroup(db, nombre), `collectionGroup(${nombre})`);
  }
  for (const nombre of [
    "material",
    "Material",
    "materiales",
    "Materiales",
    "registros",
    "Registros",
    "registro",
    "Registro",
  ]) {
    escuchar(collectionGroup(db, nombre), `collectionGroup(${nombre})`);
  }
  escuchar(collection(db, "ingresos_material"), "ingresos_material");
  escuchar(collection(db, "ingreos_material"), "ingreos_material");
  escuchar(collection(db, "bodega"), "bodega");
  escuchar(collection(db, "transporte_activos"), "transporte_activos");

  return () => {
    window.removeEventListener(REPDIMAR_ONLINE_EVENT, onOnlineChange);
    unsubs.forEach((fn) => {
      try {
        fn();
      } catch (_) {
        /* noop */
      }
    });
    unsubs.length = 0;
    if (timer) clearTimeout(timer);
  };
}
