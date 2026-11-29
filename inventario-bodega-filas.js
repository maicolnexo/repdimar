/**
 * Misma cadena de datos que `bodega.js` para armar las filas del control de inventario:
 * registros reales en `bodega/.../registros`, cantidades de `ingresos_material`, fallback y categorías.
 */
import { collection, db, getDocs } from "./firebase-init.js?v=actualiza2";
import {
  cargarMapaCategoriasPorId,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerCantidadDoc,
  leerPesoKg,
  normalizarClaveMaterial,
  parsePesoFlexible,
} from "./recoleccion.js";

function parseSoloGgDoc(data) {
  const raw = data?.g ?? data?.G;
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const n = parsePesoFlexible(raw);
  return Number.isFinite(n) ? n : null;
}

function gPersistidoPorValores(vals) {
  if (!vals || !vals.length) return null;
  const primera = vals[0];
  if (vals.every((v) => Math.abs(v - primera) < 1e-9)) return Math.round(primera);
  const suma = vals.reduce((a, v) => a + v, 0);
  return Math.round(suma);
}

function construirInventarioPorMaterial(docs, mapCat) {
  /** @type {Map<string, {material: string, kg: number, cant: number, docs: number, valoresG: number[]}>} */
  const map = new Map();
  docs.forEach((docSnap) => {
    const data = docSnap.data();
    const mat = etiquetaMaterialBodega(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur =
      map.get(key) || {
        material: mat,
        kg: 0,
        cant: 0,
        docs: 0,
        valoresG: [],
      };
    cur.kg += leerPesoKg(data) || 0;
    cur.cant += leerCantidadDoc(data) || 0;
    cur.docs += 1;
    const soloG = parseSoloGgDoc(data);
    if (soloG != null) cur.valoresG.push(soloG);
    if (String(mat).length > String(cur.material).length) cur.material = String(mat);
    map.set(key, cur);
  });
  const filas = Array.from(map.values()).map(({ valoresG, ...rest }) => ({
    ...rest,
    gPersistido: gPersistidoPorValores(valoresG),
  }));
  return filas.sort((a, b) => b.kg - a.kg);
}

async function leerDocsBodegaRegistros() {
  const snapRaiz = await getDocs(collection(db, "bodega"));
  const registrosSnaps = await Promise.all(
    snapRaiz.docs.map(async (p) => {
      const nombres = ["registros", "Registros", "registro", "Registro"];
      const out = [];
      for (const nombre of nombres) {
        try {
          const sub = await getDocs(collection(db, "bodega", p.id, nombre));
          sub.docs.forEach((d) => {
            out.push({
              id: d.id,
              data: () => ({
                ...d.data(),
                __repdimarPath: d.ref.path,
                __repdimarRefPath: d.ref.path,
                __repdimarSubcoleccion: nombre,
              }),
            });
          });
          if (!sub.empty) break;
        } catch {
          /* siguiente variante */
        }
      }
      return out;
    })
  );
  return {
    personas: snapRaiz.docs.length,
    registros: registrosSnaps.flat(),
  };
}

async function leerDocsIngresosMaterial() {
  const snapRaiz = await getDocs(collection(db, "ingresos_material"));
  const registrosSnaps = await Promise.all(
    snapRaiz.docs.map(async (p) => {
      const nombres = ["material", "Material", "materiales", "Materiales"];
      const out = [];
      for (const nombre of nombres) {
        try {
          const sub = await getDocs(collection(db, "ingresos_material", p.id, nombre));
          sub.docs.forEach((d) => {
            out.push({
              id: d.id,
              data: () => ({
                ...d.data(),
                __repdimarPath: d.ref.path,
                __repdimarSubcoleccion: nombre,
              }),
            });
          });
          if (!sub.empty) break;
        } catch {
          /* siguiente */
        }
      }
      return out;
    })
  );
  return {
    personas: snapRaiz.docs.length,
    registros: registrosSnaps.flat(),
  };
}

function construirCantidadProduccionDesdeIngresos(docs, mapCat) {
  /** @type {Map<string, number>} */
  const cantPorKey = new Map();
  (docs || []).forEach((docSnap) => {
    const data = docSnap.data();
    const mat = etiquetaIngresoMaterial(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur = cantPorKey.get(key) || 0;
    cantPorKey.set(key, cur + (leerCantidadDoc(data) || 0));
  });
  return cantPorKey;
}

function construirInventarioDesdeIngresos(registros, mapCat) {
  /** @type {Map<string, {material: string, kg: number, cant: number, docs: number}>} */
  const map = new Map();
  (registros || []).forEach((data) => {
    const mat = etiquetaIngresoMaterial(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur =
      map.get(key) || { material: mat, kg: 0, cant: 0, docs: 0 };
    cur.kg += leerPesoKg(data) || 0;
    cur.cant += leerCantidadDoc(data) || 0;
    cur.docs += 1;
    if (String(mat).length > String(cur.material).length) cur.material = String(mat);
    map.set(key, cur);
  });
  return Array.from(map.values()).sort((a, b) => b.kg - a.kg);
}

function expandirFilasConCategorias(filas, mapCat) {
  if (!mapCat || typeof mapCat.forEach !== "function") return filas || [];
  const out = new Map();
  (filas || []).forEach((r) => {
    const key = normalizarClaveMaterial(r.material);
    out.set(key, { ...r, material: String(r.material) });
  });
  mapCat.forEach((nombre) => {
    const n = String(nombre || "").trim();
    if (!n) return;
    const key = normalizarClaveMaterial(n);
    if (!out.has(key))
      out.set(key, {
        material: n,
        kg: 0,
        cant: 0,
        docs: 0,
        gPersistido: null,
      });
  });
  return [...out.values()];
}

/**
 * Igual que la tabla de bodega con inputs en venta = 0:
 * - kgProducción: suma pesos en registros (columna «Kg producción»).
 * - kgEntrada: referencia sumada / ingresos (columna «Kg entrada»).
 * - kgDisponible: persistido `g` o entrada (stock operativo para asignar).
 * - saldoKg: producción − disponible (lo que la tabla muestra como saldo con venta 0 en el sentido producción vs stock).
 */
export function metricasFilaComoVistaBodega(r) {
  const kg = Number(r.kg) || 0;
  const cant = Number(r.cant) || 0;
  const gPv =
    r.gPersistido != null && Number.isFinite(Number(r.gPersistido))
      ? Math.round(Number(r.gPersistido))
      : null;
  const baseKgActual =
    gPv != null ? gPv : Math.max(0, Math.round(cant));
  const kgDisponible = Math.max(0, baseKgActual);
  const saldoKg = Math.max(0, kg - kgDisponible);
  return {
    kgProduccion: kg,
    kgEntrada: cant,
    kgDisponible,
    saldoKg,
    usaGPersistido: gPv != null,
    gPersistido: gPv,
  };
}

/**
 * @returns {Promise<{ filas: object[], mapCat: Map<string,string> }>}
 */
export async function cargarFilasInventarioBodegaMismaVista() {
  const mapCat = await cargarMapaCategoriasPorId();
  const [bodegaReal, ingresosReal] = await Promise.all([
    leerDocsBodegaRegistros(),
    leerDocsIngresosMaterial(),
  ]);

  let filas = construirInventarioPorMaterial(bodegaReal.registros || [], mapCat);
  const cantProduccion = construirCantidadProduccionDesdeIngresos(
    ingresosReal.registros || [],
    mapCat
  );
  filas = filas.map((r) => {
    const key = normalizarClaveMaterial(r.material);
    const cant = cantProduccion.get(key);
    return {
      ...r,
      cant: typeof cant === "number" ? cant : r.cant,
    };
  });

  if (!filas.length) {
    const registros = await coleccionarRegistrosIngresosMaterial();
    filas = construirInventarioDesdeIngresos(registros, mapCat);
  }

  filas = expandirFilasConCategorias(filas, mapCat);
  filas.sort(
    (a, b) =>
      (b.kg || 0) - (a.kg || 0) ||
      String(a.material).localeCompare(String(b.material), "es")
  );

  return { filas, mapCat };
}

export { normalizarClaveMaterial };
