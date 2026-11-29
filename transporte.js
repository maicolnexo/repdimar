// transporte.js — Panel monitoreo: lista operarios (operators) + datos de viaje (transporte_activos/{id})
import { collection, db, doc, getDoc, getDocFromServer, onSnapshot } from "./firebase-init.js?v=actualiza2";

/** Viaje activo por operario (mismo ID que en `operators`) */
const COLECCION_TRANSPORTE = "transporte_activos";
/** Colección de operarios en Firebase (consola: …/operators/…) */
const COLECCION_OPERADORES = "operators";

const PLACEHOLDER_FOTO =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect fill="#333" width="120" height="120"/><circle fill="#666" cx="60" cy="44" r="18"/><path fill="#666" d="M30 98c0-18 14-32 30-32s30 14 30 32v6H30z"/></svg>`
  );

const MAPA_DEFAULT = { lat: 4.711, lng: -74.0721, zoom: 12 };

/** Si la última escritura es más reciente que esto, mostramos “En vivo”. */
const SEGUIMIENTO_RECIENTE_MS = 120 * 1000;

/** @type {import("leaflet").Map | null} */
let mapa = null;
/** @type {import("leaflet").Polyline | null} */
let polyline = null;
/** @type {import("leaflet").Marker | null} */
let marcador = null;

let demoTimer = null;
/** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
let operadoresDocs = [];
let idOperadorSeleccionado = null;
/** @type {Record<string, unknown> | null} */
let transporteDocData = null;

let unsubOperadores = null;
let unsubTransporteDoc = null;

/** Lista ordenada para el buscador: { id, label } */
let operadoresOpciones = [];
let comboOperarioEnfocado = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let comboOperarioBlurTimer = null;
let comboOperarioIndiceActivo = -1;

function $(id) {
  return document.getElementById(id);
}

function escapar(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function textoNormBusqueda(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function mostrarError(msg) {
  const el = $("transporte-banner-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

/**
 * Panel “app ↔ web”: ruta Firestore, LED según frescura de `ultimaActualizacion`, detalle de coords.
 * @param {string | null} idOp
 * @param {Record<string, unknown> | null | undefined} data
 */
function actualizarPanelSeguimientoApp(idOp, data) {
  const panel = $("transporte-seguimiento-panel");
  const pathEl = $("transporte-seguimiento-ruta");
  const led = $("transporte-led-en-vivo");
  const detalle = $("transporte-seguimiento-detalle");
  const demo = $("transporte-demo")?.checked;

  if (panel) panel.style.opacity = demo ? "0.55" : "1";

  const path = idOp ? `${COLECCION_TRANSPORTE}/${idOp}` : "—";
  if (pathEl) pathEl.textContent = path;

  if (demo) {
    if (led) {
      led.textContent = "Modo demo activo (no escucha Firestore)";
      led.className = "transporte-led-seguimiento transporte-led-stale";
    }
    if (detalle) detalle.textContent = "";
    return;
  }

  if (!idOp) {
    if (led) {
      led.textContent = "Seleccione un operario";
      led.className = "transporte-led-seguimiento";
    }
    if (detalle) detalle.textContent = "";
    return;
  }

  const ts =
    data?.ultimaActualizacion ??
    data?.timestampUbicacion ??
    data?.updatedAt ??
    data?.lastWrite;
  let fechaMs = null;
  try {
    if (ts && typeof ts.toDate === "function") {
      const d = ts.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) fechaMs = d.getTime();
    } else if (ts && typeof ts === "object" && ts.seconds != null) {
      fechaMs = Number(ts.seconds) * 1000 + (Number(ts.nanoseconds) || 0) / 1e6;
    }
  } catch (_) {
    fechaMs = null;
  }

  const ahora = Date.now();
  const reciente =
    fechaMs != null && ahora - fechaMs >= 0 && ahora - fechaMs < SEGUIMIENTO_RECIENTE_MS;

  if (led) {
    if (!data || Object.keys(data).length === 0) {
      led.textContent = "Sin documento — la app puede crearlo al iniciar seguimiento";
      led.className = "transporte-led-seguimiento transporte-led-stale";
    } else if (fechaMs == null) {
      led.textContent = "Documento sin fecha — envíe ultimaActualizacion con cada punto";
      led.className = "transporte-led-seguimiento transporte-led-stale";
    } else if (reciente) {
      led.textContent = "● En vivo (actualizado hace segundos)";
      led.className = "transporte-led-seguimiento transporte-led-ok";
    } else {
      const min = Math.round((ahora - fechaMs) / 60000);
      led.textContent = `Sin señal reciente · hace ${min} min`;
      led.className = "transporte-led-seguimiento transporte-led-stale";
    }
  }

  if (detalle) {
    const raw =
      data?.ultimaUbicacion ??
      data?.ubicacion ??
      data?.ubicacionActual ??
      data?.position;
    const u = puntoDesdeFirestore(raw);
    if (u) {
      detalle.textContent = `Último punto recibido: ${u.lat.toFixed(5)}, ${u.lng.toFixed(5)}`;
    } else if (data && Object.keys(data).length) {
      detalle.textContent =
        "Documento existe pero sin ultimaUbicacion reconocible (use { lat, lng } o latitude/longitude).";
    } else {
      detalle.textContent = "";
    }
  }
}

function leerNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Punto { lat, lng } desde mapas en Firestore: objetos planos, GeoPoint web,
 * o serializaciones típicas de Android/Kotlin (latitude/longitude).
 * @param {unknown} p
 */
function puntoDesdeFirestore(p) {
  if (p == null) return null;
  if (typeof p !== "object") return null;
  const o = /** @type {Record<string, unknown>} */ (p);
  let lat = leerNum(
    o.lat ?? o.latitude ?? o.Latitude ?? o._latitude
  );
  let lng = leerNum(
    o.lng ?? o.longitude ?? o.Longitude ?? o.lon ?? o._longitude
  );
  if (lat == null || lng == null) return null;
  return { lat, lng };
}

function leerRolOperador(d) {
  if (!d || typeof d !== "object") return "";
  const r =
    d.rol ??
    d.Rol ??
    d.role ??
    d.tipoPerfil ??
    d.perfil ??
    d.tipoUsuario ??
    d.nivel;
  if (r == null || r === "") return "";
  return String(r).trim();
}

/**
 * Etiqueta legible para el desplegable a partir del documento `operators` (incluye `rol`).
 * @param {Record<string, unknown>} data
 * @param {string} id
 */
function etiquetaOperador(data, id) {
  const d = data || {};
  const nom = String(
    d.nombre ??
      d.name ??
      d.displayName ??
      d.Nombre ??
      d.nombreCompleto ??
      [d.nombres, d.apellidos].filter(Boolean).join(" ") ??
      d.email ??
      ""
  ).trim();
  const base = (nom || id).slice(0, 44);
  const rol = leerRolOperador(d);
  if (!rol) return base.slice(0, 72);
  return `${base} · ${rol}`.slice(0, 88);
}

/** URL de foto en doc operario (raíz o dentro de perfil/usuario, etc.). */
function obtenerUrlFotoOperador(d) {
  const root = String(
    d.fotoUrl ??
      d.fotoURL ??
      d.photoURL ??
      d.photoUrl ??
      d.imagen ??
      d.avatar ??
      d.urlFoto ??
      d.url_foto ??
      ""
  ).trim();
  if (root && root !== "null") return root;
  const subkeys = ["perfil", "usuario", "profile", "datos", "operator", "operario", "contacto", "personal"];
  for (const sk of subkeys) {
    const sub = d[sk];
    if (!sub || typeof sub !== "object") continue;
    const u = String(
      sub.fotoUrl ??
        sub.fotoURL ??
        sub.photoURL ??
        sub.photoUrl ??
        sub.imagen ??
        sub.avatar ??
        sub.urlFoto ??
        ""
    ).trim();
    if (u && u !== "null") return u;
  }
  return "";
}

/**
 * Campos de conductor típicos en `operators`.
 * @param {Record<string, unknown>} op
 */
function extraerConductorDesdeOperador(op) {
  const d = op || {};
  const nombre = String(
    d.nombre ?? d.name ?? d.displayName ?? d.Nombre ?? [d.nombres, d.apellidos].filter(Boolean).join(" ") ?? ""
  ).trim();
  const telefono = String(d.telefono ?? d.phone ?? d.movil ?? d.celular ?? d.telefonoMovil ?? "").trim();
  const licencia = String(d.licencia ?? d.license ?? d.licenciaConduccion ?? "").trim();
  const fotoUrl = obtenerUrlFotoOperador(d);
  return { nombre, telefono, licencia, fotoUrl };
}

/** @param {Record<string, unknown>} data */
function normalizarEnvio(data) {
  const conductor = /** @type {Record<string, unknown>} */ (data.conductor || {});
  const vehiculo = /** @type {Record<string, unknown>} */ (data.vehiculo || {});
  const carga = /** @type {Record<string, unknown>} */ (data.carga || {});

  const nombre =
    String(conductor.nombre ?? data.conductorNombre ?? data.nombreConductor ?? "").trim() || "—";
  const telefono = String(conductor.telefono ?? data.conductorTelefono ?? data.telefono ?? "").trim() || "—";
  const licencia = String(conductor.licencia ?? data.conductorLicencia ?? data.licencia ?? "").trim() || "—";
  let fotoUrl = String(conductor.fotoUrl ?? data.conductorFotoUrl ?? data.fotoUrl ?? "").trim();
  if (!fotoUrl) {
    const enc = encodeURIComponent(nombre === "—" ? "?" : nombre);
    fotoUrl = `https://ui-avatars.com/api/?name=${enc}&size=240&background=087c0e&color=fff`;
  }

  const placa = String(vehiculo.placa ?? data.vehiculoPlaca ?? data.placa ?? "").trim() || "—";
  const tipo = String(vehiculo.tipo ?? data.vehiculoTipo ?? data.tipoVehiculo ?? "").trim() || "—";
  const marca = String(vehiculo.marca ?? data.vehiculoMarca ?? "").trim() || "—";
  const modelo = String(vehiculo.modelo ?? data.vehiculoModelo ?? "").trim() || "—";

  const descCarga = String(carga.descripcion ?? data.cargaDescripcion ?? data.descripcionCarga ?? "").trim() || "—";
  const material = String(carga.material ?? data.cargaMaterial ?? "").trim() || "—";
  const pesoKg = carga.pesoKg ?? data.cargaPesoKg ?? data.pesoKg;
  const unidades = carga.unidades ?? data.cargaUnidades ?? data.unidades;

  const ult =
    data.ultimaUbicacion ??
    data.ubicacion ??
    data.ubicacionActual ??
    data.position ??
    data.location ??
    data.coordenadas ??
    data.coords ??
    data.lastLocation;
  let ultima = puntoDesdeFirestore(ult);
  if (!ultima) {
    const la = leerNum(data.latitud ?? data.lat);
    const lo = leerNum(data.longitud ?? data.lng ?? data.lon);
    if (la != null && lo != null) ultima = { lat: la, lng: lo };
  }

  const rawHistorial =
    data.puntosRuta ??
    data.rutaHistorial ??
    data.historialUbicaciones ??
    data.trazoUbicacion ??
    data.ruta ??
    [];
  const historial = [];
  if (Array.isArray(rawHistorial)) {
    for (const item of rawHistorial) {
      const pt = puntoDesdeFirestore(item);
      if (pt) historial.push(pt);
    }
  }

  const estado = String(data.estado ?? "").trim() || "activo";

  return {
    nombre,
    telefono,
    licencia,
    fotoUrl,
    placa,
    tipo,
    marca,
    modelo,
    descCarga,
    material,
    pesoKg,
    unidades,
    ultima,
    historial,
    estado,
  };
}

/**
 * Combina datos del documento operario con el de transporte (si existe).
 * @param {Record<string, unknown> | null | undefined} transporteRaw
 * @param {Record<string, unknown> | null | undefined} operadorRaw
 */
function normalizarVistaOperario(transporteRaw, operadorRaw) {
  const n = normalizarEnvio(transporteRaw || {});
  const c = extraerConductorDesdeOperador(operadorRaw || {});
  const usar = (val, fallback) => (val && String(val).trim() ? String(val).trim() : fallback);

  const fotoUrl = usar(c.fotoUrl, "") || n.fotoUrl;

  return {
    ...n,
    nombre: usar(c.nombre, n.nombre),
    telefono: usar(c.telefono, n.telefono),
    licencia: usar(c.licencia, n.licencia),
    fotoUrl,
  };
}

function pintarDL(el, pares) {
  if (!el) return;
  el.innerHTML = pares
    .map(([k, v]) => `<dt>${escapar(k)}</dt><dd>${escapar(v)}</dd>`)
    .join("");
}

function formatearPeso(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("es-ES", { maximumFractionDigits: 2 })} kg`;
}

function formatearUnidades(v) {
  if (v == null || v === "") return "—";
  const n = Number(v);
  if (Number.isFinite(n)) return n.toLocaleString("es-ES");
  return String(v);
}

/** @param {ReturnType<typeof normalizarEnvio>} n */
function pintarPanel(n) {
  const img = /** @type {HTMLImageElement | null} */ ($("conductor-foto"));
  if (img) {
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.src = n.fotoUrl || PLACEHOLDER_FOTO;
    img.onerror = () => {
      img.onerror = null;
      img.src = PLACEHOLDER_FOTO;
    };
  }

  pintarDL($("conductor-datos"), [
    ["Nombre", n.nombre],
    ["Teléfono", n.telefono],
    ["Licencia", n.licencia],
  ]);

  pintarDL($("vehiculo-datos"), [
    ["Placa", n.placa],
    ["Tipo", n.tipo],
    ["Marca", n.marca],
    ["Modelo", n.modelo],
  ]);

  pintarDL($("carga-datos"), [
    ["Descripción", n.descCarga],
    ["Material", n.material],
    ["Peso", formatearPeso(n.pesoKg)],
    ["Unidades", formatearUnidades(n.unidades)],
  ]);

  const chip = $("transporte-estado");
  if (chip) {
    chip.textContent = n.estado;
    chip.className = "estado-chip" + (String(n.estado).toLowerCase().includes("ruta") ? " en-ruta" : "");
  }
}

function asegurarMapa() {
  if (typeof window.L === "undefined") {
    mostrarError("No se pudo cargar el mapa (Leaflet). Comprueba la conexión a internet.");
    return false;
  }
  const cont = $("mapa-ruta");
  if (!cont || mapa) return !!mapa;

  mapa = window.L.map(cont, { scrollWheelZoom: true });
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap",
  }).addTo(mapa);

  polyline = window.L.polyline([], { color: "#087c0e", weight: 4, opacity: 0.85 }).addTo(mapa);
  marcador = window.L.circleMarker(MAPA_DEFAULT, {
    radius: 10,
    color: "#0a3d12",
    fillColor: "#2ecc71",
    fillOpacity: 0.95,
  }).addTo(mapa);

  mapa.setView([MAPA_DEFAULT.lat, MAPA_DEFAULT.lng], MAPA_DEFAULT.zoom);
  return true;
}

/** @param {{ lat: number, lng: number }[]} puntos */
function actualizarMapa(puntos, leyenda) {
  if (!asegurarMapa() || !mapa || !polyline || !marcador) return;

  const validos = puntos.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!validos.length) {
    $("mapa-leyenda") && ($("mapa-leyenda").textContent = leyenda || "Sin coordenadas aún.");
    return;
  }

  polyline.setLatLngs(validos.map((p) => [p.lat, p.lng]));
  const ult = validos[validos.length - 1];
  marcador.setLatLng([ult.lat, ult.lng]);

  if (validos.length === 1) {
    mapa.setView([ult.lat, ult.lng], 14);
  } else {
    mapa.fitBounds(polyline.getBounds(), { padding: [24, 24], maxZoom: 15 });
  }

  const leg = $("mapa-leyenda");
  if (leg) leg.textContent = leyenda || `${validos.length} punto(s) en la ruta.`;
}

/** @param {ReturnType<typeof normalizarEnvio>} n */
function aplicarEnvioANormalizado(n) {
  pintarPanel(n);

  const puntos = [];
  if (n.historial.length) {
    for (const p of n.historial) puntos.push(p);
  }
  if (n.ultima) {
    const last = puntos[puntos.length - 1];
    if (!last || last.lat !== n.ultima.lat || last.lng !== n.ultima.lng) {
      puntos.push(n.ultima);
    }
  }

  const leyenda = n.ultima
    ? `Última posición: ${n.ultima.lat.toFixed(5)}, ${n.ultima.lng.toFixed(5)}`
    : "Esperando primera ubicación del conductor.";

  actualizarMapa(puntos, leyenda);
}

let demoIndice = 0;

const DEMO_RUTA = [
  { lat: 4.65, lng: -74.08 },
  { lat: 4.662, lng: -74.071 },
  { lat: 4.678, lng: -74.062 },
  { lat: 4.691, lng: -74.055 },
  { lat: 4.702, lng: -74.048 },
  { lat: 4.708, lng: -74.038 },
];

function detenerDemo() {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
}

function iniciarDemo() {
  detenerDemo();
  mostrarError("");
  const n = normalizarEnvio({
    conductor: {
      nombre: "Demo Conductor",
      telefono: "+57 300 000 0000",
      licencia: "C1-123456789",
      fotoUrl: "",
    },
    vehiculo: { placa: "ABC123", tipo: "Camión", marca: "Mercedes", modelo: "Atego" },
    carga: {
      descripcion: "Reciclaje clasificado — Ruta planta",
      material: "Plástico PET",
      pesoKg: 2400,
      unidades: 42,
    },
    estado: "en_ruta",
  });

  demoIndice = 0;
  const tick = () => {
    const slice = DEMO_RUTA.slice(0, Math.min(demoIndice + 1, DEMO_RUTA.length));
    const ult = slice[slice.length - 1];
    aplicarEnvioANormalizado({
      ...n,
      ultima: ult,
      historial: slice,
    });
    const act = $("transporte-actualizado");
    if (act) act.textContent = `Demo: actualizado ${new Date().toLocaleTimeString("es-ES")}`;
    demoIndice = (demoIndice + 1) % DEMO_RUTA.length;
  };
  tick();
  demoTimer = setInterval(tick, 2500);
}

function etiquetaSeleccionActual() {
  const op = operadoresOpciones.find((o) => o.id === idOperadorSeleccionado);
  return op ? op.label : "";
}

function textoBusquedaOperarioTransporte() {
  if (!idOperadorSeleccionado) return "";
  const et = String(etiquetaSeleccionActual() || "").trim();
  return et || idOperadorSeleccionado;
}

function cerrarSugerenciasOperario() {
  const ul = $("transporte-operario-sugerencias");
  const inp = $("transporte-operario-busqueda");
  const combo = $("transporte-operario-combo");
  if (ul) {
    ul.hidden = true;
    ul.innerHTML = "";
  }
  if (inp) inp.setAttribute("aria-expanded", "false");
  comboOperarioIndiceActivo = -1;
}

function filtrosOpcionesPorTexto(raw) {
  const q = textoNormBusqueda(raw);
  if (!q) return operadoresOpciones.slice();
  return operadoresOpciones.filter(
    (o) =>
      textoNormBusqueda(o.label).includes(q) ||
      textoNormBusqueda(o.id).includes(q)
  );
}

function pintarSugerenciasOperario(candidatos) {
  const ul = $("transporte-operario-sugerencias");
  const inp = $("transporte-operario-busqueda");
  if (!ul) return;
  ul.innerHTML = "";
  comboOperarioIndiceActivo = candidatos.length ? 0 : -1;
  for (let i = 0; i < candidatos.length; i++) {
    const row = candidatos[i];
    const li = document.createElement("li");
    li.role = "option";
    li.dataset.id = row.id;
    li.textContent = row.label;
    li.tabIndex = -1;
    if (i === 0) li.setAttribute("aria-selected", "true");
    ul.appendChild(li);
  }
  const mostrar = candidatos.length > 0;
  ul.hidden = !mostrar;
  if (inp) inp.setAttribute("aria-expanded", mostrar ? "true" : "false");
}

/** Aplica selección desde la búsqueda (o lista Firestore tras refresh). El select oculto se mantiene alineado. */
function aplicarOperarioSeleccionado(idDeseado, forzarSuscripcion = true) {
  const demo = $("transporte-demo")?.checked;
  const sel = $("transporte-selector-operarios");
  if (sel && idDeseado) sel.value = idDeseado;
  idOperadorSeleccionado = idDeseado || null;
  if (!demo && forzarSuscripcion) suscribirTransporteParaOperador(idOperadorSeleccionado);
}

/** Sincroniza el texto visible del input con el operario elegido. @param {boolean} [forzar] Escribe aunque el input esté enfocado. */
function sincronizarTextoBusquedaOperario(forzar = false) {
  const inp = $("transporte-operario-busqueda");
  if (!inp || (!forzar && comboOperarioEnfocado)) return;
  inp.value = textoBusquedaOperarioTransporte();
}

function seleccionDesdeListaOperario(idDoc) {
  if (!idDoc || $("transporte-demo")?.checked) return;
  aplicarOperarioSeleccionado(idDoc, true);
  cerrarSugerenciasOperario();
  const inp = $("transporte-operario-busqueda");
  if (inp && !inp.value.trim()) {
    inp.value = textoBusquedaOperarioTransporte();
  }
}

function destacarOpcionActiva(nuevaIdx, candidatos) {
  const ul = $("transporte-operario-sugerencias");
  if (!ul?.children?.length || nuevaIdx < 0 || nuevaIdx >= candidatos.length) return;
  comboOperarioIndiceActivo = nuevaIdx;
  [...ul.children].forEach((node, idx) => {
    node.toggleAttribute("aria-selected", idx === nuevaIdx);
  });
  ul.children[nuevaIdx].scrollIntoView({ block: "nearest" });
}

function setupComboBusquedaOperarios() {
  const inp = $("transporte-operario-busqueda");
  const ul = $("transporte-operario-sugerencias");
  if (!inp || !ul) return;

  const candidatosParaEvento = () => filtrosOpcionesPorTexto(inp.value);

  inp.addEventListener("focus", () => {
    if ($("transporte-demo")?.checked) return;
    comboOperarioEnfocado = true;
    if (comboOperarioBlurTimer) clearTimeout(comboOperarioBlurTimer);
    comboOperarioBlurTimer = null;
    pintarSugerenciasOperario(candidatosParaEvento());
  });

  inp.addEventListener("input", () => {
    if ($("transporte-demo")?.checked) return;
    pintarSugerenciasOperario(candidatosParaEvento());
  });

  inp.addEventListener("keydown", (e) => {
    if ($("transporte-demo")?.checked || ul.hidden) {
      if (e.key === "Escape") cerrarSugerenciasOperario();
      return;
    }
    const cands = candidatosParaEvento();
    if (!cands.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const n = Math.min(comboOperarioIndiceActivo + 1, cands.length - 1);
      destacarOpcionActiva(Math.max(n, 0), cands);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const n = comboOperarioIndiceActivo <= 0 ? cands.length - 1 : comboOperarioIndiceActivo - 1;
      destacarOpcionActiva(n, cands);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const idx = comboOperarioIndiceActivo >= 0 ? comboOperarioIndiceActivo : 0;
      const idSel = cands[idx]?.id;
      if (idSel) seleccionDesdeListaOperario(idSel);
    } else if (e.key === "Escape") {
      cerrarSugerenciasOperario();
    }
  });

  inp.addEventListener("blur", () => {
    if (comboOperarioBlurTimer) clearTimeout(comboOperarioBlurTimer);
    comboOperarioBlurTimer = setTimeout(() => {
      comboOperarioEnfocado = false;
      comboOperarioBlurTimer = null;
      cerrarSugerenciasOperario();
      const v = inp.value.trim();
      if (v === "") {
        sincronizarTextoBusquedaOperario();
      }
    }, 180);
  });

  ul.addEventListener("mousedown", (ev) => {
    const li = ev.target.closest("li[data-id]");
    if (!li) return;
    ev.preventDefault();
    seleccionDesdeListaOperario(li.dataset.id ?? "");
    inp.blur();
  });
}

function llenarSelectorOperarios(docs) {
  const sel = $("transporte-selector-operarios");
  if (!sel) return;
  const prev = idOperadorSeleccionado;
  const inp = $("transporte-operario-busqueda");

  sel.innerHTML = "";
  operadoresOpciones = [];

  if (!docs.length) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "(sin operarios en operators)";
    sel.appendChild(o);
    sel.disabled = true;
    if (inp) {
      inp.value = "";
      inp.disabled = true;
      inp.placeholder = "Sin operarios en Firestore";
    }
    idOperadorSeleccionado = null;
    cerrarSugerenciasOperario();
    return;
  }

  sel.disabled = false;
  if (inp) inp.disabled = !!$("transporte-demo")?.checked;

  operadoresOpciones = docs.map((d) => ({
    id: d.id,
    label: etiquetaOperador(d.data(), d.id),
  }));
  operadoresOpciones.sort((a, b) =>
    a.label.localeCompare(b.label, "es", { sensitivity: "base" })
  );

  for (const row of operadoresOpciones) {
    const o = document.createElement("option");
    o.value = row.id;
    o.textContent = row.label;
    sel.appendChild(o);
  }

  let elegido =
    prev && docs.some((x) => x.id === prev) ? prev : docs[0].id;
  idOperadorSeleccionado = elegido;
  sel.value = elegido;
  if (inp) {
    inp.placeholder = "Escribe nombre, rol o ID…";
    if (!comboOperarioEnfocado && prev !== elegido) sincronizarTextoBusquedaOperario();
  }
}

/** @returns {import("firebase/firestore").QueryDocumentSnapshot | undefined} */
function operadorSeleccionadoDoc() {
  if (!idOperadorSeleccionado) return undefined;
  return operadoresDocs.find((d) => d.id === idOperadorSeleccionado);
}

async function refrescarVistaOperario() {
  if ($("transporte-demo")?.checked) return;

  const opSnap = operadorSeleccionadoDoc();
  if (!opSnap) {
    pintarPanel(
      normalizarEnvio({
        conductor: { nombre: "—", telefono: "—", licencia: "—", fotoUrl: "" },
        vehiculo: {},
        carga: {},
      })
    );
    actualizarMapa([], "Selecciona un operario con el buscador.");
    $("transporte-estado") && ($("transporte-estado").textContent = "—");
    $("transporte-actualizado") && ($("transporte-actualizado").textContent = "");
    actualizarPanelSeguimientoApp(null, null);
    return;
  }

  /** Lista puede ir en caché sin fotoUrl; leemos el doc del operario desde servidor. */
  let opData = opSnap.data() || {};
  if (idOperadorSeleccionado) {
    const refOp = doc(db, COLECCION_OPERADORES, idOperadorSeleccionado);
    try {
      const srv = await getDocFromServer(refOp);
      if (srv.exists()) opData = srv.data() || {};
    } catch (e) {
      console.warn("transporte: getDocFromServer operators", e);
      try {
        const loc = await getDoc(refOp);
        if (loc.exists()) opData = loc.data() || {};
      } catch (e2) {
        console.warn("transporte: getDoc operators", e2);
      }
    }
  }

  const n = normalizarVistaOperario(transporteDocData ?? undefined, opData);
  aplicarEnvioANormalizado(n);

  actualizarPanelSeguimientoApp(
    idOperadorSeleccionado,
    /** @type {Record<string, unknown> | null | undefined} */ (transporteDocData)
  );

  const ts = transporteDocData?.ultimaActualizacion;
  const act = $("transporte-actualizado");
  if (act) {
    try {
      if (ts && typeof ts.toDate === "function") {
        act.textContent = `Última actualización viaje: ${ts.toDate().toLocaleString("es-ES")}`;
      } else if (!transporteDocData || Object.keys(transporteDocData).length === 0) {
        act.textContent = "Sin documento de viaje — crea transporte_activos/" + idOperadorSeleccionado;
      } else {
        act.textContent = `Sincronizado: ${new Date().toLocaleTimeString("es-ES")}`;
      }
    } catch {
      act.textContent = "";
    }
  }
}

function suscribirTransporteParaOperador(opId) {
  if (unsubTransporteDoc) {
    unsubTransporteDoc();
    unsubTransporteDoc = null;
  }
  transporteDocData = null;

  if (!opId || $("transporte-demo")?.checked) {
    void refrescarVistaOperario();
    return;
  }

  try {
    const ref = doc(db, COLECCION_TRANSPORTE, opId);
    unsubTransporteDoc = onSnapshot(
      ref,
      (snap) => {
        transporteDocData = snap.exists() ? snap.data() : null;
        if (!$("transporte-demo")?.checked) void refrescarVistaOperario();
      },
      (err) => {
        console.warn("transporte_activos doc:", err);
        transporteDocData = null;
        void refrescarVistaOperario();
      }
    );
  } catch (e) {
    console.error(e);
    void refrescarVistaOperario();
  }
}

function suscribirOperadores() {
  if (unsubOperadores) {
    unsubOperadores();
    unsubOperadores = null;
  }
  try {
    unsubOperadores = onSnapshot(
      collection(db, COLECCION_OPERADORES),
      (snap) => {
        mostrarError("");
        operadoresDocs = snap.docs;
        llenarSelectorOperarios(operadoresDocs);
        if ($("transporte-demo")?.checked) return;
        suscribirTransporteParaOperador(idOperadorSeleccionado);
        /* operators puede cambiar (foto, nombre) sin que transporte_activos emita otro evento */
        void refrescarVistaOperario();
      },
      (err) => {
        console.error("operators:", err);
        mostrarError(
          `No se pudo leer la colección "${COLECCION_OPERADORES}": ${err?.message || err}. Revisa reglas de Firestore.`
        );
        operadoresDocs = [];
        llenarSelectorOperarios([]);
      }
    );
  } catch (e) {
    console.error(e);
    mostrarError(String(e?.message || e));
  }
}

function init() {
  const demo = $("transporte-demo");
  const inpBusq = $("transporte-operario-busqueda");

  setupComboBusquedaOperarios();

  const contratoPre = $("transporte-contrato-pre");
  if (contratoPre) {
    contratoPre.textContent = JSON.stringify(
      {
        _comentario:
          "Ejemplo para merge desde la app (servicio en primer plano). Colección: transporte_activos — ID = mismo que operators/{id}",
        ultimaUbicacion: { lat: 4.65, lng: -74.072 },
        ultimaActualizacion: "Timestamp · usar FieldValue.serverTimestamp()",
        puntosRuta: [{ lat: 4.65, lng: -74.072 }],
        estado: "en_ruta",
        seguimientoActivo: true,
      },
      null,
      2
    );
  }

  $("transporte-btn-copy-ruta")?.addEventListener("click", async () => {
    const id = idOperadorSeleccionado;
    if (!id) {
      mostrarError("Seleccione un operario para copiar la ruta del documento.");
      setTimeout(() => mostrarError(""), 4000);
      return;
    }
    const path = `${COLECCION_TRANSPORTE}/${id}`;
    try {
      await navigator.clipboard.writeText(path);
      mostrarError("");
    } catch (e) {
      console.warn(e);
      mostrarError(`No se pudo copiar al portapapeles. Ruta: ${path}`);
    }
  });

  if (demo) {
    demo.addEventListener("change", () => {
      if (demo.checked) {
        if (unsubTransporteDoc) {
          unsubTransporteDoc();
          unsubTransporteDoc = null;
        }
        detenerDemo();
        iniciarDemo();
        if (inpBusq) inpBusq.disabled = true;
        actualizarPanelSeguimientoApp(idOperadorSeleccionado, transporteDocData ?? undefined);
      } else {
        detenerDemo();
        if (inpBusq) inpBusq.disabled = operadoresDocs.length === 0;
        suscribirTransporteParaOperador(idOperadorSeleccionado);
      }
    });
  }

  suscribirOperadores();

  setTimeout(() => {
    if (demo?.checked) {
      if ($("transporte-operario-busqueda")) $("transporte-operario-busqueda").disabled = true;
      iniciarDemo();
    } else if (!operadoresDocs.length) {
      pintarPanel(
        normalizarEnvio({
          conductor: { nombre: "—", telefono: "—", licencia: "—", fotoUrl: "" },
          vehiculo: {},
          carga: {},
        })
      );
      actualizarMapa([], "No hay operarios en operators o aún se están cargando.");
    }
    actualizarPanelSeguimientoApp(
      idOperadorSeleccionado,
      /** @type {Record<string, unknown> | null | undefined} */ (transporteDocData)
    );
  }, 400);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
