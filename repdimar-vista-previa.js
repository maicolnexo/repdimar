/**
 * Vista previa Offline: guarda la última sincronización Online
 * para consultar/filtrar sin red; al reconectar se actualiza con datos vivos.
 */

const PREFIX = "repdimar-vista-previa:";

/**
 * @param {string} clave — p. ej. "index", "bodega"
 * @param {unknown} datos — objeto serializable (JSON)
 */
export function guardarVistaPrevia(clave, datos) {
  const k = String(clave || "").trim();
  if (!k) return false;
  try {
    const payload = {
      savedAt: new Date().toISOString(),
      savedAtMs: Date.now(),
      datos,
    };
    localStorage.setItem(PREFIX + k, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.warn("Vista previa: no se pudo guardar", k, e);
    return false;
  }
}

/**
 * @param {string} clave
 * @returns {{ savedAt: string, savedAtMs: number, datos: any } | null}
 */
export function leerVistaPrevia(clave) {
  const k = String(clave || "").trim();
  if (!k) return null;
  try {
    const raw = localStorage.getItem(PREFIX + k);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object" || o.datos == null) return null;
    return {
      savedAt: String(o.savedAt || ""),
      savedAtMs: Number(o.savedAtMs) || 0,
      datos: o.datos,
    };
  } catch {
    return null;
  }
}

/**
 * @param {string} clave
 */
export function borrarVistaPrevia(clave) {
  try {
    localStorage.removeItem(PREFIX + String(clave || "").trim());
  } catch {
    /* noop */
  }
}

/**
 * Texto legible de la fecha guardada.
 * @param {string} clave
 */
export function textoFechaVistaPrevia(clave) {
  const v = leerVistaPrevia(clave);
  if (!v?.savedAtMs) return "";
  try {
    return new Date(v.savedAtMs).toLocaleString("es-ES");
  } catch {
    return v.savedAt || "";
  }
}

/** Map ↔ JSON */
export function mapAJson(map) {
  if (!(map instanceof Map)) return [];
  return Array.from(map.entries());
}

export function jsonAMap(entries) {
  const m = new Map();
  if (!Array.isArray(entries)) return m;
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    m.set(pair[0], pair[1]);
  }
  return m;
}
