/** Catálogo de aplicaciones del menú y su estado activo/inactivo. */

export const LS_APPS = "repdimar-apps-activas";

export const APLICACIONES = [
  {
    id: "recoleccion",
    nombre: "Recolección y clasificación",
    detalle: "Ingreso de material y clasificación",
    paginas: ["recoleccion.html", "clasificacion.html"],
  },
  {
    id: "historial",
    nombre: "Historial e ingresos",
    detalle: "Consulta del historial y los ingresos",
    paginas: ["historial.html", "ingresos.html"],
  },
  {
    id: "bodega",
    nombre: "Bodega y pesaje",
    detalle: "Inventario, pesaje y salida comercial",
    paginas: ["bodega.html", "pesaje.html"],
  },
  {
    id: "transporte",
    nombre: "Transporte y procesamiento",
    detalle: "Rutas, transporte y procesamiento",
    paginas: ["transporte.html", "procesamiento.html"],
  },
  {
    id: "usuarios",
    nombre: "Usuarios y operadores",
    detalle: "Operarios y accesos",
    paginas: ["usuarios.html", "operadores.html"],
  },
  {
    id: "estadisticas",
    nombre: "Estadísticas y recaudos",
    detalle: "Informes, recaudos y ventas",
    paginas: ["estadisticas.html", "recaudos.html", "control-recaudos.html", "tarifas.html", "punto-pago.html"],
  },
  {
    id: "nfc",
    nombre: "NFC",
    detalle: "Lectura y revisión NFC",
    paginas: ["nfc.html", "tarjetas.html"],
  },
  {
    id: "ayuda",
    nombre: "Ayuda",
    detalle: "Manual y preguntas de la aplicación",
    paginas: ["ayuda.html", "ayuda1.html"],
  },
];

export function mapaAppsPorDefecto() {
  /** @type {Record<string, boolean>} */
  const mapa = {};
  for (const app of APLICACIONES) mapa[app.id] = true;
  return mapa;
}

export function normalizarMapaApps(raw) {
  const base = mapaAppsPorDefecto();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  for (const app of APLICACIONES) {
    if (typeof raw[app.id] === "boolean") base[app.id] = raw[app.id];
  }
  return base;
}

export function leerAppsLocal() {
  try {
    const txt = localStorage.getItem(LS_APPS);
    if (!txt) return mapaAppsPorDefecto();
    return normalizarMapaApps(JSON.parse(txt));
  } catch {
    return mapaAppsPorDefecto();
  }
}

export function guardarAppsLocal(mapa) {
  const limpio = normalizarMapaApps(mapa);
  try {
    localStorage.setItem(LS_APPS, JSON.stringify(limpio));
  } catch {
    /* sin almacenamiento */
  }
  return limpio;
}

export function appDePagina(archivo) {
  const nombre = String(archivo || "").toLowerCase();
  return APLICACIONES.find((app) => app.paginas.includes(nombre)) || null;
}
