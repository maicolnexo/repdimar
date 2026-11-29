// recoleccion.js — Totales generales + app móvil + desglose por colección
import {
  db,
  collection,
  collectionGroup,
  getDocs,
  getDocsFromServer,
} from "./firebase-init.js?v=actualiza2";
import { suscribirFirestoreAdministracion } from "./firestore-tiempo-real.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";
import {
  construirResumenBodega,
  resumenBodegaConFiltro,
} from "./bodega-panel.js";

/** Raíz(es) en Firestore (algunos proyectos tienen typo «ingreos»). */
const COLECCION_RAICES_INGRESOS = ["ingresos_material", "ingreos_material"];

/** Textos que la app guarda cuando no eligió material real (no usar como nombre). */
const PATRON_TEXTO_SIN_MATERIAL =
  /^(sin especificar|sin clasificar|sin definir|sin nombre|n\/?a|[-–—]|\.{2,})$/i;

export function esTextoPlaceholderMaterial(s) {
  if (s == null) return true;
  const t = String(s).trim();
  if (!t) return true;
  return PATRON_TEXTO_SIN_MATERIAL.test(t);
}

export function primeraCadenaUtil(candidatos) {
  for (const c of candidatos) {
    if (c == null) continue;
    if (typeof c === "object") continue;
    const s = typeof c === "string" ? c.trim() : String(c).trim();
    if (!s || esTextoPlaceholderMaterial(s)) continue;
    return s;
  }
  return "";
}

/** ID si el valor es una referencia de documento Firestore u objeto con `id`. */
export function idDocumentoFirestore(val) {
  if (val == null || typeof val !== "object") return null;
  if (typeof val.id === "string" && val.id.length > 0) return val.id;
  return null;
}

/**
 * Mapa categorías: doc id → nombre visible (colección `categorias`).
 * Permite resolver registros que solo guardan id / referencia.
 */
export async function cargarMapaCategoriasPorId() {
  const map = new Map();
  try {
    const snap = await getDocs(collection(db, "categorias"));
    snap.forEach((d) => {
      const data = d.data();
      const nombre = primeraCadenaUtil([
        data.nombre,
        data.Nombre,
        data.name,
        data.titulo,
        data.Titulo,
        data.label,
        data.descripcion,
      ]);
      map.set(d.id, nombre || d.id);
    });
  } catch (e) {
    console.warn("recoleccion: cargarMapaCategoriasPorId", e);
  }
  return map;
}

/** Convierte peso desde número o texto tipo "250 kg" / "1.234,5 kg" (común en apps). */
export function parsePesoFlexible(val) {
  if (val == null) return 0;
  if (typeof val === "number" && !Number.isNaN(val)) return val;
  let s = String(val)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/kg/gi, "")
    .trim();

  // Normaliza formatos tipo "14.333.333,00" (ES) y "14,333,333.00" (EN)
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    // Asumimos miles con "." y decimales con ","
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (hasComma && !hasDot) {
    // Solo coma → decimal
    s = s.replace(",", ".");
  } else if (!hasComma && hasDot) {
    // Solo puntos: si hay varios, probablemente son separadores de miles
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) s = s.replace(/\./g, "");
  }

  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}

/**
 * Peso en kg desde distintos nombres de campo (app / consola).
 * `b` / `B`: peso total en documentos compactos de ingresos_material.
 */
export function leerPesoKg(data) {
  const raw =
    // Campo corto usado en algunos registros: "f" (peso)
    data.f ??
    data.F ??
    data.b ??
    data.B ??
    data.peso ??
    data.Peso ??
    data.pesoFinal ??
    data.PesoFinal ??
    data.peso_final ??
    data.pesoTotal ??
    data.peso_total ??
    data.kilos ??
    data.kg ??
    data.pesoKg;
  if (raw == null || raw === "") return 0;
  if (typeof raw === "number" && !Number.isNaN(raw)) return raw;
  return parsePesoFlexible(raw);
}

/** Cantidad / unidades desde distintos nombres de campo. */
export function leerCantidadDoc(data) {
  const raw =
    // Campo corto usado en algunos registros: "g" (cantidad/unidades)
    data.g ??
    data.G ??
    data.cantidad ??
    data.Cantidad ??
    data.unidades ??
    data.cantidadUnidades ??
    data.Unidades;
  if (raw == null || raw === "") return 0;
  const n = parseFloat(raw);
  return Number.isNaN(n) ? 0 : n;
}

function nombreDesdeMapaCategoria(id, categoriasPorId) {
  if (id == null || categoriasPorId == null) return null;
  const key = String(id);
  if (!categoriasPorId.has(key)) return null;
  const n = categoriasPorId.get(key);
  return n && !esTextoPlaceholderMaterial(String(n)) ? String(n) : null;
}

function idsPrioridadCampoC(data) {
  /** @type {string[]} */
  const out = [];
  for (const campo of [data.c, data.C]) {
    if (campo == null) continue;
    const refId = idDocumentoFirestore(campo);
    if (refId) out.push(refId);
    if (typeof campo !== "object") {
      const s = String(campo).trim();
      if (s) out.push(s);
    }
  }
  return out;
}

function resolverNombrePorIds(data, categoriasPorId) {
  /* Primero `c` / `C`: en la app suele ser el ID de categoría del tipo de material */
  const ids = [
    ...idsPrioridadCampoC(data),
    data.idCategoria,
    data.categoriaId,
    data.id_categoria,
    data.categoria_id,
    data.categoriaID,
    data.materialId,
    data.idMaterial,
    data.id_material,
    data.tipoMaterialId,
    data.idTipoMaterial,
    idDocumentoFirestore(data.material),
    idDocumentoFirestore(data.Material),
    idDocumentoFirestore(data.categoria),
    idDocumentoFirestore(data.Categoria),
    idDocumentoFirestore(data.materialRef),
    idDocumentoFirestore(data.categoriaRef),
    idDocumentoFirestore(data.refCategoria),
    idDocumentoFirestore(data.refMaterial),
  ];
  const visto = new Set();
  for (const id of ids) {
    if (id == null || id === "") continue;
    const key = String(id);
    if (visto.has(key)) continue;
    visto.add(key);
    const nom = nombreDesdeMapaCategoria(key, categoriasPorId);
    if (nom) return nom;
  }
  return null;
}

/** Si el texto coincide con el nombre de alguna categoría, devuelve el nombre canónico del mapa. */
function nombreCategoriaPorNombreVisible(texto, categoriasPorId) {
  if (!texto || categoriasPorId == null) return null;
  const t = String(texto)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!t) return null;
  for (const nombre of categoriasPorId.values()) {
    const n = String(nombre).trim();
    const nt = n
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (nt === t) return n;
  }
  return null;
}

/**
 * En ingresos_material muchos registros traen el tipo/nombre del material en `c` (texto o ID).
 * Si ya no resolvió resolverNombrePorIds, usar ese valor tal cual (prioridad sobre `e` u otros).
 */
function etiquetaTipoMaterialCampoC(data, categoriasPorId) {
  for (const campo of [data.c, data.C]) {
    if (campo == null) continue;
    if (typeof campo === "object") {
      const refId = idDocumentoFirestore(campo);
      if (refId && categoriasPorId != null && categoriasPorId.has(refId)) {
        const nom = categoriasPorId.get(refId);
        if (nom && !esTextoPlaceholderMaterial(String(nom))) return String(nom);
      }
      if (!refId) {
        const anidado = primeraCadenaUtil([
          campo.nombre,
          campo.Nombre,
          campo.name,
          campo.label,
          campo.titulo,
        ]);
        if (anidado) return anidado;
      }
      continue;
    }
    const s = String(campo).trim();
    if (!s || esTextoPlaceholderMaterial(s)) continue;
    const canon = nombreCategoriaPorNombreVisible(s, categoriasPorId);
    return canon || s;
  }
  return null;
}

/**
 * Texto para agrupar materiales en bodega (la app puede usar nombre/tipo en vez de categoria).
 */
export function etiquetaMaterialBodega(data, categoriasPorId = null) {
  if (!data || typeof data !== "object") return "Sin clasificar";
  const porId = resolverNombrePorIds(data, categoriasPorId);
  if (porId) return porId;

  const m = primeraCadenaUtil([
    // Campo corto usado en algunos registros: "e" (material/etiqueta)
    data.e,
    data.E,
    data.categoria,
    data.Categoria,
    data.material,
    data.Material,
    typeof data.material === "string" ? data.material : null,
    data.nombreMaterial,
    data.nombre_material,
    data.tipoMaterial,
    data.tipo_material,
    data.nombre,
    data.Nombre,
    data.tipo,
    data.Tipo,
    data.producto,
    data.descripcionMaterial,
    data.clasificacion,
    data.rubro,
  ]);
  return m || "Sin clasificar";
}

/** Etiqueta para agrupar ingresos (raíz o subcolección material). */
export function etiquetaIngresoMaterial(data, categoriasPorId = null) {
  if (!data || typeof data !== "object") return "Sin clasificar";

  const porId = resolverNombrePorIds(data, categoriasPorId);
  if (porId) return porId;

  const desdeC = etiquetaTipoMaterialCampoC(data, categoriasPorId);
  if (desdeC) return desdeC;

  let nestedNombre = "";
  if (
    data.material != null &&
    typeof data.material === "object" &&
    !idDocumentoFirestore(data.material)
  ) {
    nestedNombre = primeraCadenaUtil([
      data.material.nombre,
      data.material.Nombre,
      data.material.name,
      data.material.label,
      data.material.titulo,
    ]);
  }

  const m = primeraCadenaUtil([
    nestedNombre,
    // Campo corto usado en algunos registros: "e" (material/etiqueta)
    data.e,
    data.E,
    typeof data.material === "string" ? data.material : null,
    typeof data.Material === "string" ? data.Material : null,
    data.nombreMaterial,
    data.nombre_material,
    data.materialNombre,
    data.NombreMaterial,
    data.nombre,
    data.Nombre,
    data.name,
    data.tipoMaterial,
    data.tipo_material,
    data.tipoMaterialNombre,
    data.categoria,
    data.Categoria,
    data.categoriaNombre,
    data.descripcionMaterial,
    data.descripcion,
    data.Descripcion,
    data.label,
    data.etiqueta,
    data.producto,
    data.Producto,
    data.tipo_material,
    data.tipo,
    data.Tipo,
    data.codigoMaterial,
    data.codigo_material,
    data.clasificacion,
    data.rubro,
  ]);
  return m || "Sin clasificar";
}

/** Ruta esperada: ingresos_material/{persona}/material/{fecha u otro id} */
export function esSubcoleccionMaterialIngresos(ref) {
  const p = ref.path;
  return p.startsWith("ingresos_material/") && p.includes("/material/");
}

function tieneDatosIngresoRaiz(data) {
  if (!data || typeof data !== "object") return false;
  if (etiquetaIngresoMaterial(data) !== "Sin clasificar") return true;
  return !!(
    data.c != null ||
    data.C != null ||
    data.b != null ||
    data.B != null ||
    data.material ||
    data.Material ||
    data.categoria ||
    data.Categoria ||
    data.peso != null ||
    data.Peso != null ||
    data.cantidad != null ||
    data.Cantidad != null ||
    data.unidades != null ||
    data.idCategoria ||
    data.categoriaId ||
    data.id_categoria ||
    data.materialId ||
    data.idMaterial ||
    idDocumentoFirestore(data.material) ||
    idDocumentoFirestore(data.categoria) ||
    idDocumentoFirestore(data.c)
  );
}

function esRutaBajoIngresosMaterial(path) {
  return COLECCION_RAICES_INGRESOS.some((r) => path.startsWith(`${r}/`));
}

/** Solo textos útiles del documento padre (recolector o fecha), sin pesos. */
function valorContextoIngreso(v) {
  if (v == null || v === "") return undefined;
  const t = typeof v;
  if (t === "string") {
    const s = v.trim();
    return s || undefined;
  }
  if (t === "number" || t === "boolean") return v;
  if (t === "object") {
    if (typeof v.toDate === "function") return undefined;
    const nom = v.nombre ?? v.Nombre ?? v.name ?? v.label ?? v.titulo;
    if (typeof nom === "string" && nom.trim()) return nom.trim();
    if (typeof v.id === "string" && v.id.trim()) return v.id.trim();
  }
  return undefined;
}

function registroIngreso(data, path, recolectorId, padres = []) {
  const out = { ...data, __repdimarPath: path };
  if (recolectorId) out.__repdimarRecolector = recolectorId;
  const ctx = {};
  for (const padre of padres) {
    if (!padre || typeof padre !== "object") continue;
    for (const [k, v] of Object.entries(padre)) {
      if (!k || k.startsWith("__") || ctx[k] != null) continue;
      const plano = valorContextoIngreso(v);
      if (plano !== undefined) ctx[k] = plano;
    }
  }
  if (Object.keys(ctx).length) out.__repdimarPadre = ctx;
  return out;
}

/**
 * Trae todos los docs en subcolecciones llamadas material/Material/… bajo ingresos_material.
 * Cubre rutas que la lectura padre-a-hijo podría omitir y alinea con la lista de la app.
 */
async function mergeIngresosPorCollectionGroup(pathsVistos, out) {
  const groupNames = [
    "material",
    "Material",
    "materiales",
    "Materiales",
    "registros",
    "Registros",
    "items",
    "Items",
    "lineas",
    "Lineas",
    "fechas",
    "fecha",
    "Fecha",
    "recolecciones",
    "Recolecciones",
  ];
  for (const gn of groupNames) {
    try {
      let snap;
      try {
        snap = await getDocsFromServer(collectionGroup(db, gn));
      } catch (e) {
        snap = await getDocs(collectionGroup(db, gn));
      }
      snap.forEach((d) => {
        const path = d.ref.path;
        if (!esRutaBajoIngresosMaterial(path)) return;
        if (pathsVistos.has(path)) return;
        pathsVistos.add(path);
        const partes = path.split("/");
        const recolector = partes.length >= 2 ? partes[1] : "";
        out.push(registroIngreso(d.data(), path, recolector));
      });
    } catch (e) {
      console.warn(`recoleccion collectionGroup("${gn}")`, e);
    }
  }
}

/**
 * Subcolecciones bajo cada recolector / persona.
 * Incluye fechas de recolección y nombres típicos de la app móvil.
 */
const SUBCOLECCIONES_INGRESO = [
  "material",
  "Material",
  "materiales",
  "Materiales",
  "registros",
  "Registros",
  "ingresos",
  "Ingresos",
  "fechas",
  "Fecha",
  "fecha",
  "recolecciones",
  "Recolecciones",
  "porFecha",
  "dias",
  "Dias",
  "coleccion",
  "items",
  "Items",
];

/** Segundo nivel: …/recolector/sub1/docIntermedio/sub2/docHoja (campo `c` = material). */
const SUBCOLECCIONES_INGRESO_PROFUNDO = [
  ...SUBCOLECCIONES_INGRESO,
  "data",
  "Data",
  "detalle",
  "Detalle",
  "lineas",
  "Lineas",
  "docs",
  "Docs",
];

async function getDocsIngresoFlexible(collRef) {
  try {
    return await getDocsFromServer(collRef);
  } catch (e) {
    return await getDocs(collRef);
  }
}

/**
 * Registros de ingreso: raíz con datos + subcolecciones bajo cada persona/recolector.
 * Soporta rutas con dos niveles (recolector → fecha u otra → documento con campo `c`).
 * Lee desde el servidor para evitar caché antigua; deduplica por ruta del documento.
 */
export async function coleccionarRegistrosIngresosMaterial() {
  const out = [];
  const pathsVistos = new Set();

  for (const nombreRaiz of COLECCION_RAICES_INGRESOS) {
    let snapRoot;
    try {
      snapRoot = await getDocsFromServer(collection(db, nombreRaiz));
    } catch (e) {
      console.warn(`getDocsFromServer ${nombreRaiz}, fallback getDocs:`, e);
      try {
        snapRoot = await getDocs(collection(db, nombreRaiz));
      } catch (e2) {
        console.warn(`colección ${nombreRaiz} no disponible:`, e2);
        continue;
      }
    }

    snapRoot.forEach((docSnap) => {
      const data = docSnap.data();
      if (!tieneDatosIngresoRaiz(data)) return;
      const key = `${nombreRaiz}:raiz:${docSnap.id}`;
      if (pathsVistos.has(key)) return;
      pathsVistos.add(key);
      out.push(registroIngreso(data, key, docSnap.id));
    });

    for (const docRecolector of snapRoot.docs) {
      for (const nombreSub of SUBCOLECCIONES_INGRESO) {
        try {
          const subRef = collection(
            db,
            nombreRaiz,
            docRecolector.id,
            nombreSub
          );
          const subSnap = await getDocsIngresoFlexible(subRef);

          for (const d of subSnap.docs) {
            const pathNivel1 = d.ref.path;
            let hojasLeidas = 0;

            for (const nombreSub2 of SUBCOLECCIONES_INGRESO_PROFUNDO) {
              try {
                const deepRef = collection(
                  db,
                  nombreRaiz,
                  docRecolector.id,
                  nombreSub,
                  d.id,
                  nombreSub2
                );
                const deepSnap = await getDocsIngresoFlexible(deepRef);
                deepSnap.forEach((leaf) => {
                  const p = leaf.ref.path;
                  if (pathsVistos.has(p)) return;
                  pathsVistos.add(p);
                  out.push(
                    registroIngreso(leaf.data(), p, docRecolector.id, [
                      docRecolector.data(),
                      d.data(),
                    ])
                  );
                  hojasLeidas += 1;
                });
              } catch (_) {
                /* subcolección ausente */
              }
            }

            if (hojasLeidas === 0) {
              if (pathsVistos.has(pathNivel1)) continue;
              const dat = d.data();
              if (tieneDatosIngresoRaiz(dat)) {
                pathsVistos.add(pathNivel1);
                out.push(
                  registroIngreso(dat, pathNivel1, docRecolector.id, [docRecolector.data()])
                );
              }
            }
          }
        } catch (_) {
          /* subcolección inexistente */
        }
      }
    }
  }

  await mergeIngresosPorCollectionGroup(pathsVistos, out);

  return out;
}

/** Agrupa una lista ya cargada (evita doble lectura a Firestore). */
export function agruparRegistrosIngresosPorMaterial(
  registros,
  categoriasPorId = null
) {
  const map = new Map();
  registros.forEach((data) => {
    const nombre = etiquetaIngresoMaterial(data, categoriasPorId);
    const peso = leerPesoKg(data);
    const cantidad = leerCantidadDoc(data);
    const cur = map.get(nombre) || { peso: 0, cantidad: 0, num_docs: 0 };
    cur.peso += peso;
    cur.cantidad += cantidad;
    cur.num_docs += 1;
    map.set(nombre, cur);
  });
  return aggFromMap(map);
}

export function normalizarClaveMaterial(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function aggFromMap(map) {
  const filas = Array.from(map.entries()).map(([material, v]) => ({
    material,
    peso_total: v.peso,
    cantidad_total: v.cantidad,
    num_docs: v.num_docs,
  }));
  filas.sort((a, b) => b.peso_total - a.peso_total);
  const peso_global = filas.reduce((s, r) => s + r.peso_total, 0);
  const cantidad_global = filas.reduce((s, r) => s + r.cantidad_total, 0);
  const docs_global = filas.reduce((s, r) => s + r.num_docs, 0);
  return { filas, peso_global, cantidad_global, docs_global, vacio: filas.length === 0 };
}

/** Une documentos de estadisticas (una o más rutas de nombre de subcolección). */
function acumularPorEstadisticasDocs(estDocs, byCatId) {
  estDocs.forEach((estDoc) => {
    const parent = estDoc.ref.parent?.parent;
    if (!parent) return;
    const catId = parent.id;
    const d = estDoc.data();
    const cur = byCatId.get(catId) || { peso: 0, cantidad: 0, num_docs: 0 };
    cur.peso += parsePesoFlexible(d.peso ?? d.Peso);
    cur.cantidad += parseFloat(d.cantidad ?? d.Cantidad) || 0;
    cur.num_docs += 1;
    byCatId.set(catId, cur);
  });
}

/** Fecha más reciente en documentos de estadísticas de la app (último registro reportado). */
export async function obtenerFechaUltimoRegistroApp() {
  let max = new Date(0);
  const leerFecha = (data) => {
    const raw =
      data.fecha ??
      data.Fecha ??
      data.timestamp ??
      data.createdAt ??
      data.date ??
      data.fechaRegistro ??
      data.fecha_ingreso ??
      data.updatedAt ??
      data.fechaModificacion;
    if (raw == null) return null;
    if (typeof raw.toDate === "function") return raw.toDate();
    if (typeof raw === "string" || typeof raw === "number") {
      const d = new Date(raw);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  };

  for (const nombreGrupo of ["estadisticas", "Estadisticas"]) {
    try {
      const groupSnap = await getDocs(collectionGroup(db, nombreGrupo));
      groupSnap.forEach((estDoc) => {
        const dt = leerFecha(estDoc.data());
        if (dt && dt > max) max = dt;
      });
    } catch (e) {
      console.warn(`obtenerFechaUltimoRegistroApp: ${nombreGrupo}`, e);
    }
  }

  return max > new Date(0) ? max : null;
}

/**
 * App móvil: categorias/{id}/estadisticas/* — prueba "estadisticas" y "Estadisticas".
 */
export async function cargarTotalesDesdeAppMovil() {
  try {
    const byCatId = new Map();

    for (const nombreGrupo of ["estadisticas", "Estadisticas"]) {
      try {
        const groupSnap = await getDocs(collectionGroup(db, nombreGrupo));
        acumularPorEstadisticasDocs(groupSnap.docs, byCatId);
      } catch (e) {
        console.warn(`recoleccion: collectionGroup("${nombreGrupo}")`, e);
      }
    }

    const catsSnap = await getDocs(collection(db, "categorias"));
    const map = new Map();

    catsSnap.forEach((catDoc) => {
      const nombre =
        catDoc.data().nombre ||
        catDoc.data().Nombre ||
        catDoc.data().name ||
        catDoc.id;
      const agg = byCatId.get(catDoc.id) || { peso: 0, cantidad: 0, num_docs: 0 };
      map.set(nombre, {
        peso: agg.peso,
        cantidad: agg.cantidad,
        num_docs: agg.num_docs,
      });
    });

    byCatId.forEach((agg, catId) => {
      if (!catsSnap.docs.some((d) => d.id === catId)) {
        map.set(`Categoría (${catId.slice(0, 8)}…)`, {
          peso: agg.peso,
          cantidad: agg.cantidad,
          num_docs: agg.num_docs,
        });
      }
    });

    return aggFromMap(map);
  } catch (e) {
    console.warn("recoleccion: no se pudo leer categorías/estadísticas", e);
    return {
      filas: [],
      peso_global: 0,
      cantidad_global: 0,
      docs_global: 0,
      vacio: true,
      error: e,
    };
  }
}

export async function cargarTotalesPorMaterialRecolectado() {
  try {
    const [registros, mapCat] = await Promise.all([
      coleccionarRegistrosIngresosMaterial(),
      cargarMapaCategoriasPorId(),
    ]);
    return agruparRegistrosIngresosPorMaterial(registros, mapCat);
  } catch (e) {
    console.error("recoleccion ingresos_material:", e);
    return {
      filas: [],
      peso_global: 0,
      cantidad_global: 0,
      docs_global: 0,
      vacio: true,
      error: e,
    };
  }
}

/** Agrupa documentos ya leídos de `bodega` (evita un segundo getDocs). */
export function agruparDocumentosBodegaPorMaterial(
  docSnaps,
  categoriasPorId = null
) {
  const map = new Map();
  docSnaps.forEach((docSnap) => {
    let data;
    try {
      data = docSnap.data();
    } catch (_) {
      return;
    }
    const nombre = etiquetaMaterialBodega(data, categoriasPorId);
    const peso = leerPesoKg(data);
    const cantidad = leerCantidadDoc(data);
    const cur = map.get(nombre) || { peso: 0, cantidad: 0, num_docs: 0 };
    cur.peso += peso;
    cur.cantidad += cantidad;
    cur.num_docs += 1;
    map.set(nombre, cur);
  });
  return aggFromMap(map);
}

export async function cargarTotalesBodegaPorCategoria(
  categoriasPorId = null
) {
  try {
    const snapshot = await getDocs(collection(db, "bodega"));
    const agg = agruparDocumentosBodegaPorMaterial(
      snapshot.docs,
      categoriasPorId
    );
    return agg;
  } catch (e) {
    console.error("recoleccion bodega:", e);
    return {
      filas: [],
      peso_global: 0,
      cantidad_global: 0,
      docs_global: 0,
      vacio: true,
      error: e,
    };
  }
}

/**
 * Una sola tabla con todos los registros de ingresos + bodega agrupados por material (totales generales).
 * @param {object[] | null} registrosIngPrecargados — si viene de una lectura previa, evita duplicar consultas.
 * @param {Map<string,string>|null} categoriasPorId — mapa id categoría → nombre; si es null se carga desde Firestore.
 */
export async function cargarTotalesGeneralesRegistros(
  registrosIngPrecargados = null,
  categoriasPorId = null
) {
  try {
    const map = new Map();

    const catMap =
      categoriasPorId ?? (await cargarMapaCategoriasPorId());

    const registrosIng =
      registrosIngPrecargados ??
      (await coleccionarRegistrosIngresosMaterial());
    registrosIng.forEach((data) => {
      const etiqueta = etiquetaIngresoMaterial(data, catMap);
      const key = normalizarClaveMaterial(etiqueta);
      const cur =
        map.get(key) || {
          etiqueta: etiqueta,
          peso: 0,
          cantidad: 0,
          nIngresos: 0,
          nBodega: 0,
        };
      cur.peso += leerPesoKg(data);
      cur.cantidad += leerCantidadDoc(data);
      cur.nIngresos += 1;
      if (etiqueta.length > (cur.etiqueta || "").length) cur.etiqueta = etiqueta;
      map.set(key, cur);
    });

    const snapB = await getDocs(collection(db, "bodega"));
    snapB.forEach((docSnap) => {
      const data = docSnap.data();
      const etiqueta = etiquetaMaterialBodega(data, catMap);
      const key = normalizarClaveMaterial(etiqueta);
      const cur =
        map.get(key) || {
          etiqueta: etiqueta,
          peso: 0,
          cantidad: 0,
          nIngresos: 0,
          nBodega: 0,
        };
      cur.peso += leerPesoKg(data);
      cur.cantidad += leerCantidadDoc(data);
      cur.nBodega += 1;
      if (etiqueta.length > (cur.etiqueta || "").length) cur.etiqueta = etiqueta;
      map.set(key, cur);
    });

    const filas = Array.from(map.entries())
      .map(([key, v]) => ({
        material: v.etiqueta || key,
        peso_total: v.peso,
        cantidad_total: v.cantidad,
        num_docs: v.nIngresos + v.nBodega,
        nIngresos: v.nIngresos,
        nBodega: v.nBodega,
      }))
      .sort((a, b) => b.peso_total - a.peso_total);

    const peso_global = filas.reduce((s, r) => s + r.peso_total, 0);
    const cantidad_global = filas.reduce((s, r) => s + r.cantidad_total, 0);
    const docs_global = filas.reduce((s, r) => s + r.num_docs, 0);

    return {
      filas,
      peso_global,
      cantidad_global,
      docs_global,
      vacio: filas.length === 0,
      numDocIngresos: registrosIng.length,
      numDocBodega: snapB.size,
    };
  } catch (e) {
    console.error("recoleccion totales generales:", e);
    return {
      filas: [],
      peso_global: 0,
      cantidad_global: 0,
      docs_global: 0,
      vacio: true,
      error: e,
      numDocIngresos: 0,
      numDocBodega: 0,
    };
  }
}

function escHtml(s) {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

function formatoCantidad(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function htmlKpisResumen(appMovil, ingresos, bodega, metaIngresos = {}) {
  const pesoApp = appMovil.peso_global ?? 0;
  const pesoIng = ingresos.peso_global ?? 0;
  const pesoBod = bodega.peso_global ?? 0;

  const docsApp = appMovil.docs_global || 0;
  const docsIng = ingresos.docs_global ?? 0;
  const docsBod = bodega.docs_global ?? 0;
  const docsSumaria = docsApp + docsIng + docsBod;

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:18px;">
      <div style="background:#1a2d3d;padding:12px;border-radius:6px;border-left:4px solid #4da6ff;">
        <div style="color:#8ab;font-size:0.72em;">Peso total · App (categorías)</div>
        <div style="color:#cfe8ff;font-size:1.35em;font-weight:bold;">${textoPesoDesdeKg(pesoApp)}</div>
      </div>
      <div style="background:#1e3d1e;padding:12px;border-radius:6px;border-left:4px solid #087c0e;">
        <div style="color:#9c9;font-size:0.72em;">Peso · ingresos_material</div>
        <div style="color:#9f9;font-size:1.35em;font-weight:bold;">${textoPesoDesdeKg(pesoIng)}</div>
      </div>
      <div style="background:#2d251a;padding:12px;border-radius:6px;border-left:4px solid #c90;">
        <div style="color:#cb8;font-size:0.72em;">Peso · bodega</div>
        <div style="color:#fc8;font-size:1.35em;font-weight:bold;">${textoPesoDesdeKg(pesoBod)}</div>
      </div>
      <div style="background:#252525;padding:12px;border-radius:6px;border-left:4px solid #888;">
        <div style="color:#aaa;font-size:0.72em;">Docs · app + ingresos + bodega</div>
        <div style="color:#ddd;font-size:1.35em;font-weight:bold;">${docsSumaria}</div>
      </div>
    </div>`;
}

function tablaTotalesSoloTabla({
  filas,
  peso_global,
  cantidad_global,
  docs_global,
  colUltimo,
  thMaterial = "Material / categoría",
}) {
  const filasHtml = filas
    .map(
      (r) => `
    <tr>
      <td style="text-align:left;padding:10px 12px;border-bottom:1px solid #333;">${escHtml(r.material)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#9fdf9f;font-weight:600;">${textoPesoDesdeKg(r.peso_total)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;">${formatoCantidad(r.cantidad_total)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#aaf;font-weight:600;">${r.num_docs}</td>
    </tr>`
    )
    .join("");

  return `
      <div style="overflow-x:auto;">
        <table class="tabla-totales-recoleccion" style="width:100%;border-collapse:collapse;background:#1a1a1a;">
          <thead>
            <tr>
              <th style="text-align:left;padding:12px;background:#2a2a2a;border-bottom:2px solid #087c0e;">${escHtml(thMaterial)}</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #087c0e;">Peso total (kg)</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #087c0e;">Cantidad total</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #087c0e;">${escHtml(colUltimo)}</th>
            </tr>
          </thead>
          <tbody>${filasHtml}</tbody>
          <tfoot>
            <tr>
              <td style="text-align:left;padding:12px;background:#1e3d1e;font-weight:bold;border-top:2px solid #087c0e;">Total general</td>
              <td style="text-align:right;padding:12px;background:#1e3d1e;font-weight:bold;color:#7fff7f;border-top:2px solid #087c0e;">${textoPesoDesdeKg(peso_global)}</td>
              <td style="text-align:right;padding:12px;background:#1e3d1e;font-weight:bold;border-top:2px solid #087c0e;">${formatoCantidad(cantidad_global)}</td>
              <td style="text-align:right;padding:12px;background:#1e3d1e;font-weight:bold;color:#ccc;border-top:2px solid #087c0e;">${docs_global}</td>
            </tr>
          </tfoot>
        </table>
      </div>`;
}

function tablaTotalesHtml({
  titulo,
  subtitulo,
  filas,
  peso_global,
  cantidad_global,
  docs_global,
  colUltimo,
  thMaterial = "Material / categoría",
}) {
  return `
    <div style="margin-bottom:22px;">
      <h3 style="color:#cfe8ff;font-size:1em;margin:0 0 6px 0;">${titulo}</h3>
      ${
        subtitulo
          ? `<p style="color:#888;font-size:0.8em;margin:0 0 10px 0;line-height:1.4;">${subtitulo}</p>`
          : ""
      }
      ${tablaTotalesSoloTabla({
        filas,
        peso_global,
        cantidad_global,
        docs_global,
        colUltimo,
        thMaterial,
      })}
    </div>`;
}

function nombresMaterialSelectorRecoleccion(bodega, ingresos, mapCategorias) {
  const nombres = new Set();
  (bodega.filas || []).forEach((r) => {
    if (r.material && String(r.material).trim()) nombres.add(String(r.material).trim());
  });
  if (ingresos?.filas?.length) {
    ingresos.filas.forEach((r) => {
      if (r.material && String(r.material).trim()) nombres.add(String(r.material).trim());
    });
  }
  if (mapCategorias && typeof mapCategorias.forEach === "function") {
    mapCategorias.forEach((nombre) => {
      if (nombre && String(nombre).trim()) nombres.add(String(nombre).trim());
    });
  }
  return [...nombres].sort((a, b) => a.localeCompare(b, "es"));
}

function htmlBodegaDetalleFiltrable(bodega, ingresos, mapCategorias) {
  const colUltimo = "Nº registros";
  const thMaterial = "Material / categoría";
  const opciones = nombresMaterialSelectorRecoleccion(
    bodega,
    ingresos,
    mapCategorias
  );
  const optionsHtml =
    `<option value="">Todos los materiales</option>` +
    opciones
      .map(
        (m) =>
          `<option value="${encodeURIComponent(m)}">${escHtml(m)}</option>`
      )
      .join("");

  const tablaIni = tablaTotalesSoloTabla({
    filas: bodega.filas,
    peso_global: bodega.peso_global,
    cantidad_global: bodega.cantidad_global,
    docs_global: bodega.docs_global,
    colUltimo,
    thMaterial,
  });

  return `
    <div class="bloque-bodega-filtrable-recoleccion" style="margin-bottom:22px;">
      <h3 style="color:#cfe8ff;font-size:1em;margin:0 0 6px 0;">Detalle: solo bodega</h3>
      <p style="color:#888;font-size:0.8em;margin:0 0 10px 0;line-height:1.4;">Existencias por categoría en inventario.</p>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px 0;">
        <label for="filtro-material-bodega-recoleccion" style="color:#ccc;font-size:0.88em;font-weight:600;">Tipo de material</label>
        <select id="filtro-material-bodega-recoleccion" aria-label="Filtrar tabla de bodega por material" style="flex:1;min-width:200px;max-width:420px;padding:8px 12px;background:#1a1a1a;color:#eee;border:1px solid #555;border-radius:4px;font-size:0.88em;">
          ${optionsHtml}
        </select>
      </div>
      <div id="tabla-bodega-recoleccion-reemplazo">
        ${tablaIni}
      </div>
    </div>`;
}

/** Tabla combinada con columna extra desglose ingresos/bodega */
function tablaTotalesCombinadosHtml(general) {
  if (general.vacio || !general.filas.length) return "";

  const filasHtml = general.filas
    .map(
      (r) => `
    <tr>
      <td style="text-align:left;padding:10px 12px;border-bottom:1px solid #333;">${escHtml(r.material)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#9fdf9f;font-weight:600;">${textoPesoDesdeKg(r.peso_total)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;">${formatoCantidad(r.cantidad_total)}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#aaa;">${r.nIngresos}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#aaa;">${r.nBodega}</td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid #333;color:#9cf;font-weight:600;">${r.num_docs}</td>
    </tr>`
    )
    .join("");

  return `
    <div style="margin-bottom:22px;">
      <h3 style="color:#eaf;font-size:1.05em;margin:0 0 6px 0;">📊 Totales generales por material (registros combinados)</h3>
      <p style="color:#888;font-size:0.8em;margin:0 0 10px 0;line-height:1.4;">
        Unifica las colecciones <strong>ingresos_material</strong> (${general.numDocIngresos ?? "—"} docs) y <strong>bodega</strong> (${general.numDocBodega ?? "—"} docs)
        agrupando por nombre de material (sin duplicar por mayúsculas).
      </p>
      <div style="overflow-x:auto;">
        <table class="tabla-totales-recoleccion" style="width:100%;border-collapse:collapse;background:#1a1a1a;">
          <thead>
            <tr>
              <th style="text-align:left;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Material</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Peso (kg)</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Cantidad</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Docs ingresos</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Docs bodega</th>
              <th style="text-align:right;padding:12px;background:#2a2a2a;border-bottom:2px solid #6a5acd;">Total docs</th>
            </tr>
          </thead>
          <tbody>${filasHtml}</tbody>
          <tfoot>
            <tr>
              <td style="text-align:left;padding:12px;background:#2a1e3d;font-weight:bold;border-top:2px solid #6a5acd;">Total</td>
              <td style="text-align:right;padding:12px;background:#2a1e3d;font-weight:bold;color:#aaf;border-top:2px solid #6a5acd;">${textoPesoDesdeKg(general.peso_global)}</td>
              <td style="text-align:right;padding:12px;background:#2a1e3d;font-weight:bold;border-top:2px solid #6a5acd;">${formatoCantidad(general.cantidad_global)}</td>
              <td colspan="2" style="text-align:center;padding:12px;background:#2a1e3d;color:#aaa;font-size:0.85em;border-top:2px solid #6a5acd;">—</td>
              <td style="text-align:right;padding:12px;background:#2a1e3d;font-weight:bold;color:#dcf;border-top:2px solid #6a5acd;">${general.docs_global}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>`;
}

function mensajeFirestore(err) {
  const code = err?.code || "";
  const msg = err?.message || String(err);
  if (code === "permission-denied") {
    return "Firestore rechazó la lectura (permission-denied). Revisa reglas de lectura y collection group sobre estadísticas.";
  }
  if (code === "failed-precondition") {
    return "Firestore devolvió failed-precondition (suele ser índice faltante). Abre la consola y sigue el enlace del error si aparece.";
  }
  if (msg.includes("Failed to fetch") || code === "unavailable") {
    return "No hubo conexión con Firebase.";
  }
  return escHtml(msg);
}

function valorSeleccionFiltroSeguro(raw) {
  if (raw == null || raw === "") return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

let chartRecIng = null;
let chartRecBod = null;
let chartRecRayo = null;

function chartGlobal() {
  return globalThis.Chart;
}

function destruirChartPorCanvas(canvas) {
  const Chart = chartGlobal();
  if (!Chart || !canvas) return;
  try {
    const inst = typeof Chart.getChart === "function" ? Chart.getChart(canvas) : null;
    if (inst && typeof inst.destroy === "function") inst.destroy();
  } catch {
    /* ignore */
  }
}

function destruirRecoleccionCharts() {
  for (const ch of [chartRecIng, chartRecBod, chartRecRayo]) {
    if (ch && typeof ch.destroy === "function") {
      try {
        ch.destroy();
      } catch {
        /* ignore */
      }
    }
  }
  // Defensa extra: si el módulo se recargó y perdimos las refs locales,
  // destruir por canvas evita el error "Canvas is already in use".
  destruirChartPorCanvas(document.getElementById("rec-canvas-ingresos"));
  destruirChartPorCanvas(document.getElementById("rec-canvas-bodega"));
  destruirChartPorCanvas(document.getElementById("rec-canvas-rayo"));

  chartRecIng = null;
  chartRecBod = null;
  chartRecRayo = null;
}

function topFilasPorPeso(filas, max = 12) {
  const arr = [...(filas || [])].filter((r) => (Number(r.peso_total) || 0) > 0);
  arr.sort(
    (a, b) => (Number(b.peso_total) || 0) - (Number(a.peso_total) || 0)
  );
  return arr.slice(0, max);
}

/** Si no hay filas pero sí peso global, una sola barra con etiqueta. */
function filasOUnTotal(filas, pesoGlobal, etiquetaFallback) {
  const top = topFilasPorPeso(filas, 12);
  if (top.length) return top;
  const g = Number(pesoGlobal) || 0;
  if (g > 0) return [{ material: etiquetaFallback, peso_total: g }];
  return [];
}

function truncEtiquetaMaterial(s, max = 16) {
  const t = String(s ?? "").trim();
  if (!t) return "—";
  return t.length <= max ? t : `${t.slice(0, max)}…`;
}

function gradienteAreaBajoLinea(ctx, chartArea, colorLinea) {
  const { top, bottom, left } = chartArea;
  const g = ctx.createLinearGradient(left, top, left, bottom);
  g.addColorStop(0, `${colorLinea}4d`);
  g.addColorStop(0.45, `${colorLinea}24`);
  g.addColorStop(1, "rgba(0,0,0,0)");
  return g;
}

function gradienteAreaComparativo2D(ctx, chartArea, c0, c1, c2) {
  const { top, bottom, left, right } = chartArea;
  const g = ctx.createLinearGradient(left, top, right, bottom);
  g.addColorStop(0, `${c0}38`);
  g.addColorStop(0.5, `${c1}30`);
  g.addColorStop(1, `${c2}38`);
  return g;
}

function opcionesLineas2D() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    animation: {
      duration: 1300,
      easing: "easeOutQuart",
      delay: (ctx) =>
        ctx.type === "data" && ctx.mode === "default"
          ? (ctx.dataIndex ?? 0) * 75
          : 0,
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: "rgba(12,22,16,0.94)",
        titleColor: "#c8f0cc",
        bodyColor: "#e8eee8",
        borderColor: "#2d5a38",
        borderWidth: 1,
        padding: 10,
      },
    },
    elements: {
      line: { capBezierPoints: true },
      point: { hitRadius: 12 },
    },
    scales: {
      x: {
        ticks: { color: "#8fa894", maxRotation: 40, font: { size: 10 } },
        grid: { color: "rgba(255,255,255,0.04)" },
      },
      y: {
        ticks: { color: "#8fa894", font: { size: 10 } },
        grid: { color: "rgba(255,255,255,0.07)" },
        beginAtZero: true,
      },
    },
  };
}

function datasetLinea2D(colorLinea) {
  return {
    borderColor: colorLinea,
    borderWidth: 2.8,
    tension: 0.38,
    cubicInterpolationMode: "monotone",
    fill: true,
    backgroundColor(ctx) {
      const { chart } = ctx;
      const { ctx: c, chartArea } = chart;
      if (!chartArea) return `${colorLinea}28`;
      return gradienteAreaBajoLinea(c, chartArea, colorLinea);
    },
    pointBackgroundColor: colorLinea,
    pointBorderColor: "rgba(255,255,255,0.9)",
    pointBorderWidth: 2,
    pointRadius: 4,
    pointHoverRadius: 7,
  };
}

/**
 * Actualiza los gráficos de la sección fija `#rec-graficos-wrap` (fuera de `#totales-recoleccion`).
 */
function actualizarGraficosRecoleccion({ appMovil, ingresos, bodega, hayAlgo }) {
  const wrap = document.getElementById("rec-graficos-wrap");
  const Chart = chartGlobal();
  destruirRecoleccionCharts();

  if (!wrap || !Chart) {
    if (wrap) wrap.hidden = true;
    return;
  }

  if (!hayAlgo) {
    wrap.hidden = true;
    return;
  }

  const filasIng = filasOUnTotal(
    ingresos?.filas,
    ingresos?.peso_global,
    "Total ingresos"
  );
  const filasBod = filasOUnTotal(
    bodega?.filas,
    bodega?.peso_global,
    "Total bodega"
  );
  const pApp = Number(appMovil?.peso_global) || 0;
  const pIng = Number(ingresos?.peso_global) || 0;
  const pBod = Number(bodega?.peso_global) || 0;

  const hayDatosGrafico =
    filasIng.length > 0 ||
    filasBod.length > 0 ||
    pApp + pIng + pBod > 0.0001;

  if (!hayDatosGrafico) {
    wrap.hidden = true;
    return;
  }

  wrap.hidden = false;

  Chart.defaults.color = "#9aaa9c";
  Chart.defaults.borderColor = "rgba(255,255,255,0.06)";

  const canvasIng = document.getElementById("rec-canvas-ingresos");
  const canvasBod = document.getElementById("rec-canvas-bodega");
  const canvasRayo = document.getElementById("rec-canvas-rayo");

  const verdeRayo = "#3cff7a";
  const ambarRayo = "#ffb020";
  const azulRayo = "#4eb8ff";

  if (canvasIng && filasIng.length) {
    chartRecIng = new Chart(canvasIng, {
      type: "line",
      data: {
        labels: filasIng.map((r) => truncEtiquetaMaterial(r.material)),
        datasets: [
          {
            label: "kg",
            data: filasIng.map((r) => Number(r.peso_total) || 0),
            ...datasetLinea2D(verdeRayo),
          },
        ],
      },
      options: opcionesLineas2D(),
    });
  }

  /* Comparativa colección ingresos_material vs bodega (tipos distintos + registros) */
  const tiposIngTot = (ingresos?.filas || []).length;
  const tiposBodTot = (bodega?.filas || []).length;
  const docsIngTot = Number(ingresos?.docs_global) || 0;
  const docsBodTot = Number(bodega?.docs_global) || 0;
  const hayComparativaMat =
    tiposIngTot + tiposBodTot + docsIngTot + docsBodTot > 0;

  if (canvasBod && hayComparativaMat) {
    const baseBod = opcionesLineas2D();
    chartRecBod = new Chart(canvasBod, {
      type: "line",
      data: {
        labels: ["Materiales distintos", "Registros en colección"],
        datasets: [
          {
            label: "ingresos_material",
            data: [tiposIngTot, docsIngTot],
            ...datasetLinea2D(verdeRayo),
            fill: false,
          },
          {
            label: "bodega",
            data: [tiposBodTot, docsBodTot],
            ...datasetLinea2D(ambarRayo),
            fill: false,
          },
        ],
      },
      options: {
        ...baseBod,
        plugins: {
          ...baseBod.plugins,
          legend: {
            display: true,
            position: "bottom",
            labels: {
              color: "#b5c9b8",
              boxWidth: 14,
              padding: 10,
              font: { size: 10 },
            },
          },
        },
      },
    });
  }

  if (canvasRayo && (pApp > 0 || pIng > 0 || pBod > 0)) {
    const colsRayo = [azulRayo, verdeRayo, ambarRayo];
    const baseRayo = opcionesLineas2D();
    chartRecRayo = new Chart(canvasRayo, {
      type: "line",
      data: {
        labels: ["App (categorías)", "Ingresos material", "Bodega"],
        datasets: [
          {
            label: "kg",
            data: [pApp, pIng, pBod],
            borderColor: verdeRayo,
            borderWidth: 3,
            tension: 0.42,
            cubicInterpolationMode: "monotone",
            fill: true,
            segment: {
              borderColor: (ctx) =>
                colsRayo[ctx.p0DataIndex] ?? verdeRayo,
              borderWidth: 3,
            },
            backgroundColor(ctx) {
              const { chart } = ctx;
              const { ctx: c, chartArea } = chart;
              if (!chartArea) return "rgba(60,255,122,0.12)";
              return gradienteAreaComparativo2D(
                c,
                chartArea,
                azulRayo,
                verdeRayo,
                ambarRayo
              );
            },
            pointBackgroundColor: colsRayo,
            pointBorderColor: "rgba(255,255,255,0.95)",
            pointBorderWidth: 2,
            pointRadius: 6,
            pointHoverRadius: 9,
          },
        ],
      },
      options: {
        ...baseRayo,
        scales: {
          ...baseRayo.scales,
          x: {
            ...baseRayo.scales.x,
            ticks: { color: "#a8c4b0", font: { size: 11, weight: 600 } },
          },
        },
      },
    });
  }
}

async function ejecutarVistaRecoleccion() {
  const el = document.getElementById("totales-recoleccion");
  if (!el) {
    console.error("No se encontró #totales-recoleccion");
    return;
  }

  const primeraCarga = el.dataset.ready !== "1";
  if (primeraCarga) {
    el.innerHTML =
      '<p style="text-align:center;color:#aaa;font-size:0.9em;">Cargando información…</p>';
  }

  let registrosLista = [];
  let mapCategorias = new Map();
  try {
    registrosLista = await coleccionarRegistrosIngresosMaterial();
  } catch (e) {
    console.error("coleccionarRegistrosIngresosMaterial:", e);
  }
  try {
    mapCategorias = await cargarMapaCategoriasPorId();
  } catch (e) {
    console.warn("cargarMapaCategoriasPorId:", e);
  }

  let settled;
  try {
    settled = await Promise.allSettled([
      cargarTotalesDesdeAppMovil(),
      Promise.resolve(
        agruparRegistrosIngresosPorMaterial(registrosLista, mapCategorias)
      ),
      getDocs(collection(db, "bodega")),
      cargarTotalesGeneralesRegistros(registrosLista, mapCategorias),
      obtenerFechaUltimoRegistroApp(),
    ]);
  } catch (err) {
    console.error("recoleccion Promise.allSettled:", err);
    el.dataset.ready = "1";
    el.innerHTML = `
      <div style="background:#331a1a;border:1px solid #844;padding:16px;border-radius:6px;">
        <p style="margin:0 0 8px 0;color:#faa;"><strong>Error al consultar Firestore</strong></p>
        <p style="margin:0;color:#ddd;font-size:0.88em;">${mensajeFirestore(err)}</p>
      </div>`;
    actualizarGraficosRecoleccion({ hayAlgo: false });
    return;
  }

  const appMovil =
    settled[0].status === "fulfilled"
      ? settled[0].value
      : { vacio: true, error: settled[0].reason };
  const ingresos =
    settled[1].status === "fulfilled"
      ? settled[1].value
      : { vacio: true, error: settled[1].reason };
  const snapshotBodega =
    settled[2].status === "fulfilled" ? settled[2].value : null;
  const general =
    settled[3].status === "fulfilled"
      ? settled[3].value
      : { vacio: true, error: settled[3].reason };
  const fechaUltimaApp =
    settled[4].status === "fulfilled" ? settled[4].value : null;

  let resumenBodegaBase;
  try {
    resumenBodegaBase = construirResumenBodega(
      snapshotBodega,
      appMovil,
      mapCategorias,
      fechaUltimaApp
    );
  } catch (e) {
    console.error("construirResumenBodega (recolección):", e);
    resumenBodegaBase = {
      total_items: 0,
      peso_total: "0.00",
      categorias: 0,
      ultima_entrada: "N/A",
      filasBodega: [],
      fuente: "error",
      error: e,
    };
  }

  const filasBod = resumenBodegaBase.filasBodega || [];
  const pesoNum =
    parseFloat(
      String(resumenBodegaBase.peso_total).replace(/\s/g, "").replace(",", ".")
    ) || filasBod.reduce((s, r) => s + (Number(r.peso_total) || 0), 0);
  const docsTot =
    typeof resumenBodegaBase.total_items === "number"
      ? resumenBodegaBase.total_items
      : filasBod.reduce((s, r) => s + (Number(r.num_docs) || 0), 0);

  const bodega = {
    vacio:
      resumenBodegaBase.fuente === "error"
        ? true
        : filasBod.length === 0 && pesoNum === 0 && docsTot === 0,
    filas: filasBod,
    peso_global: pesoNum,
    cantidad_global: filasBod.reduce(
      (s, r) => s + (Number(r.cantidad_total) || 0),
      0
    ),
    docs_global: docsTot,
    error:
      resumenBodegaBase.fuente === "error"
        ? resumenBodegaBase.error
        : undefined,
  };

  el.dataset.ready = "1";

  try {
    const partes = [];

    partes.push(
      htmlKpisResumen(appMovil, ingresos, bodega, {
        totalRegistrosLeidos: registrosLista.length,
        filasAgrupadasIngresos: ingresos.filas?.length ?? 0,
      })
    );

    /* Igual que la app: primero nombre de material + cuántos registros hay de ese nombre */
    if (!ingresos.vacio) {
      partes.push(
        tablaTotalesHtml({
          titulo: "📋 Ingresos por nombre de material",
          filas: ingresos.filas,
          peso_global: ingresos.peso_global,
          cantidad_global: ingresos.cantidad_global,
          docs_global: ingresos.docs_global,
          colUltimo: "Registros",
          thMaterial: "Nombre del material",
        })
      );
    } else if (registrosLista.length === 0 && !ingresos.error) {
      partes.push(`
        <div style="margin-bottom:18px;padding:14px;background:#2a2520;border:1px solid #554;border-radius:6px;font-size:0.88em;line-height:1.5;color:#dcb;">
          <strong>No hay documentos leídos</strong> en <code>ingresos_material</code> (ni en <code>ingreos_material</code> si existe typo).
          Si la app sí muestra datos, revisa en Firebase que la ruta sea exactamente esa colección y que los registros estén en subcolecciones como <code>…/material/…</code>.
        </div>`);
    }

    if (general.error) {
      partes.push(
        `<div style="padding:10px;background:#331800;margin-bottom:12px;border-radius:6px;font-size:0.82em;color:#fdb;">No se pudo armar la tabla combinada: ${escHtml(general.error?.message || "")}</div>`
      );
    } else if (!general.vacio) {
      partes.push(tablaTotalesCombinadosHtml(general));
    }

    if (!appMovil.vacio) {
      partes.push(
        tablaTotalesHtml({
          titulo: "Desde la app móvil (categorías / estadísticas)",
          subtitulo:
            "Colección <strong>categorias</strong> y subcolección <strong>estadisticas</strong> o <strong>Estadisticas</strong>.",
          filas: appMovil.filas,
          peso_global: appMovil.peso_global,
          cantidad_global: appMovil.cantidad_global,
          docs_global: appMovil.docs_global,
          colUltimo: "Docs estadísticas",
        })
      );
    } else if (appMovil.error) {
      partes.push(`
        <div style="margin-bottom:16px;padding:12px;background:#332600;border:1px solid #664400;border-radius:6px;font-size:0.82em;color:#ddb;">
          <strong>Categorías / estadísticas no disponibles.</strong>
          <span style="display:block;margin-top:6px;color:#fc8;">${escHtml(appMovil.error?.message || "")}</span>
        </div>`);
    }

    if (ingresos.error && ingresos.vacio) {
      partes.push(
        `<div style="margin-bottom:12px;padding:10px;background:#301010;font-size:0.82em;color:#f88;">ingresos_material: ${escHtml(ingresos.error?.message || "")}</div>`
      );
    }

    if (!bodega.vacio) {
      partes.push(
        htmlBodegaDetalleFiltrable(bodega, ingresos, mapCategorias)
      );
    }
    if (bodega.error && bodega.vacio) {
      partes.push(
        `<div style="margin-bottom:12px;padding:10px;background:#301010;font-size:0.82em;color:#f88;">bodega: ${escHtml(bodega.error?.message || "")}</div>`
      );
    }

    const hayAlgo =
      !general.vacio ||
      !appMovil.vacio ||
      !ingresos.vacio ||
      !bodega.vacio ||
      general.error ||
      appMovil.error ||
      ingresos.error ||
      bodega.error;

    if (!hayAlgo) {
      delete globalThis.__repdimarPanelBodegaRecoleccion;
      el.innerHTML = `
        <div style="background:#2a2222;border:1px solid #633;padding:16px;border-radius:6px;color:#ddd;font-size:0.88em;line-height:1.5;">
          <p style="margin:0 0 8px 0;"><strong>Sin información para mostrar</strong> en este momento.</p>
          <p style="margin:0;color:#bbb;">Cuando la app envíe datos o tengas permiso para verlos, el resumen y las gráficas se completarán solos.</p>
        </div>`;
      actualizarGraficosRecoleccion({ hayAlgo: false });
      return;
    }

    /* Mismo panel que index.js: snapshot + app + ingresos para resumenBodegaConFiltro */
    if (!bodega.vacio) {
      globalThis.__repdimarPanelBodegaRecoleccion = {
        resumenBodega: resumenBodegaBase,
        snapshotBodega,
        appMovil,
        mapCat: mapCategorias,
        registrosIng: registrosLista,
      };
    } else {
      delete globalThis.__repdimarPanelBodegaRecoleccion;
    }

    el.innerHTML = partes.join("");
    actualizarGraficosRecoleccion({
      appMovil,
      ingresos,
      bodega,
      hayAlgo: true,
    });
    if (!bodega.vacio && document.getElementById("filtro-material-bodega-recoleccion")) {
      queueMicrotask(() => aplicarFiltroBodegaRecoleccion());
    }
  } catch (err) {
    console.error(err);
    delete globalThis.__repdimarPanelBodegaRecoleccion;
    el.innerHTML = `
      <div style="background:#331a1a;border:1px solid #844;padding:16px;border-radius:6px;">
        <p style="margin:0 0 8px 0;color:#faa;"><strong>Error</strong></p>
        <p style="margin:0;color:#ddd;font-size:0.88em;">${mensajeFirestore(err)}</p>
      </div>`;
    actualizarGraficosRecoleccion({ hayAlgo: false });
  }
}

function aplicarFiltroBodegaRecoleccion() {
  const panel = globalThis.__repdimarPanelBodegaRecoleccion;
  const cont = document.getElementById("tabla-bodega-recoleccion-reemplazo");
  const sel = document.getElementById("filtro-material-bodega-recoleccion");
  if (!panel || !cont || !sel) return;

  try {
    const val = valorSeleccionFiltroSeguro(sel.value).trim();
    const res = resumenBodegaConFiltro(panel.resumenBodega, val, panel);
    const filas = res.filasBodega || [];
    const peso_global = filas.reduce((s, r) => s + (Number(r.peso_total) || 0), 0);
    const cantidad_global = filas.reduce(
      (s, r) => s + (Number(r.cantidad_total) || 0),
      0
    );
    const docs_global = filas.reduce((s, r) => s + (Number(r.num_docs) || 0), 0);

    cont.innerHTML = tablaTotalesSoloTabla({
      filas,
      peso_global,
      cantidad_global,
      docs_global,
      colUltimo: "Nº registros",
      thMaterial: "Material / categoría",
    });
  } catch (e) {
    console.error("aplicarFiltroBodegaRecoleccion:", e);
  }
}

document.addEventListener("change", (e) => {
  if (e.target?.id === "filtro-material-bodega-recoleccion") {
    aplicarFiltroBodegaRecoleccion();
  }
});

document.addEventListener("DOMContentLoaded", () => {
  ejecutarVistaRecoleccion().catch(console.error);
  suscribirFirestoreAdministracion(() => ejecutarVistaRecoleccion(), {
    debounceMs: 100,
  });
});
