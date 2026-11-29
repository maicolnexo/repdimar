/**
 * Asignación de rutas / recorridos en Firestore → colección `transporte`.
 * La app móvil puede consultar esta colección (p. ej. por operadorId + estado)
 * y seguir `paradas` o `puntosRuta` para iniciar el recorrido.
 */
import {
  addDoc,
  collection,
  db,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "./firebase-init.js?v=actualiza2";
import {
  cargarFilasInventarioBodegaMismaVista,
  metricasFilaComoVistaBodega,
  normalizarClaveMaterial,
} from "./inventario-bodega-filas.js";

const COLECCION_TRANSPORTE = "transporte";
const COLECCION_OPERADORES = "operators";
const COLECCION_VIAJE_ACTIVO = "transporte_activos";

/** @type {string | null} */
let idEdicion = null;
/** @type {import("firebase/firestore").Timestamp | null} */
let creadoPreservar = null;

function $(id) {
  return document.getElementById(id);
}

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function parseNum(v) {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

/** Peso en kg desde texto tipo 1.250,5 o 1250,5 */
function parsePesoKgCampo(v) {
  let s = String(v ?? "").trim().replace(/\s/g, "").replace(/kg/gi, "");
  if (!s) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) s = s.replace(/\./g, "").replace(",", ".");
  else if (hasComma && !hasDot) s = s.replace(",", ".");
  else if (!hasComma && hasDot) {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Geocodificación vía Photon (Komoot) — CORS OK en navegador.
 * @param {string} query
 * @returns {Promise<{ lat: number, lng: number, label: string }[]>}
 */
async function geocodificarDireccionPhoton(query) {
  const q = String(query ?? "").trim();
  if (q.length < 3) return [];
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=es&limit=8`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const feats = Array.isArray(j.features) ? j.features : [];
  /** @type {{ lat: number, lng: number, label: string }[]} */
  const out = [];
  for (const f of feats) {
    const coords = f.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const p = f.properties || {};
    const parts = [
      p.name,
      p.street && p.housenumber ? `${p.street} ${p.housenumber}` : p.street,
      p.postcode && p.city ? `${p.postcode} ${p.city}` : p.city,
      p.state,
      p.country,
    ].filter(Boolean);
    const label = parts.length ? parts.join(", ") : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    out.push({ lat, lng, label });
  }
  return out;
}

/**
 * @param {HTMLDivElement} fila
 * @param {{ lat: number, lng: number, label: string }} hit
 */
function aplicarGeocodigoAFila(fila, hit) {
  const latIn = fila.querySelector(".trp-lat");
  const lngIn = fila.querySelector(".trp-lng");
  const nom = fila.querySelector(".trp-nombre");
  const dir = fila.querySelector(".trp-dir");
  if (latIn) latIn.value = String(hit.lat);
  if (lngIn) lngIn.value = String(hit.lng);
  if (dir && !String(dir.value).trim()) dir.value = hit.label;
  if (nom && !String(nom.value).trim()) {
    const corto = hit.label.split(",")[0]?.trim() || hit.label;
    nom.value = corto.slice(0, 80);
  }
}

/**
 * @param {HTMLDivElement} fila
 */
async function ejecutarBusquedaDireccion(fila) {
  const dir = fila.querySelector(".trp-dir");
  const ul = fila.querySelector(".trp-sugerencias");
  if (!dir || !ul) return;
  const q = String(dir.value).trim();
  ul.innerHTML = "";
  if (q.length < 3) {
    ul.hidden = true;
    return;
  }
  try {
    const hits = await geocodificarDireccionPhoton(q);
    if (!hits.length) {
      ul.hidden = true;
      return;
    }
    for (const h of hits) {
      const li = document.createElement("li");
      li.textContent = h.label;
      li.dataset.lat = String(h.lat);
      li.dataset.lng = String(h.lng);
      li.dataset.label = h.label;
      li.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        aplicarGeocodigoAFila(fila, {
          lat: Number(li.dataset.lat),
          lng: Number(li.dataset.lng),
          label: String(li.dataset.label || ""),
        });
        ul.hidden = true;
        ul.innerHTML = "";
      });
      ul.appendChild(li);
    }
    ul.hidden = false;
  } catch (e) {
    console.warn("geocodificar:", e);
    ul.hidden = true;
  }
}

/**
 * @param {HTMLDivElement} fila
 */
function enlazarGeocodingFila(fila) {
  const dir = fila.querySelector(".trp-dir");
  const ul = fila.querySelector(".trp-sugerencias");
  const btn = fila.querySelector(".trp-buscar-dir");
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;

  const programar = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void ejecutarBusquedaDireccion(fila);
    }, 520);
  };

  dir?.addEventListener("input", () => {
    if (!dir.value.trim()) {
      if (debounceTimer) clearTimeout(debounceTimer);
      ul.innerHTML = "";
      ul.hidden = true;
      return;
    }
    programar();
  });

  btn?.addEventListener("click", () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    void ejecutarBusquedaDireccion(fila);
  });
}

function leerVehiculoDesdeDom() {
  return {
    placa: String($("transporte-ruta-veh-placa")?.value ?? "").trim(),
    marca: String($("transporte-ruta-veh-marca")?.value ?? "").trim(),
    modelo: String($("transporte-ruta-veh-modelo")?.value ?? "").trim(),
    tipo: String($("transporte-ruta-veh-tipo")?.value ?? "").trim(),
  };
}

function leerCargaDesdeDom() {
  const pesoKg = parsePesoKgCampo($("transporte-ruta-carga-peso")?.value);
  const unidadesRaw = String($("transporte-ruta-carga-unidades")?.value ?? "").trim();
  let unidades = parseNum(unidadesRaw);
  if (unidades == null && unidadesRaw) unidades = unidadesRaw;
  const material = String($("transporte-ruta-carga-material")?.value ?? "").trim();
  const map = globalThis.__repdimarTransporteBodegaMetricasPorMaterial;
  const row =
    material && map instanceof Map
      ? map.get(normalizarClaveMaterial(material))
      : null;
  const met = row?.metricas;
  return {
    material,
    pesoKg: pesoKg ?? null,
    unidades: unidades ?? null,
    procesamiento: String($("transporte-ruta-carga-procesamiento")?.value ?? "en_procesar"),
    inventarioBodegaOrigen: met
      ? {
          kgProduccion: met.kgProduccion,
          kgEntrada: met.kgEntrada,
          kgDisponible: met.kgDisponible,
          saldoKg: met.saldoKg,
          usaGPersistido: met.usaGPersistido,
        }
      : null,
  };
}

function aplicarVehiculoCargaAForm(v, c) {
  const veh = v && typeof v === "object" ? v : {};
  const car = c && typeof c === "object" ? c : {};
  const set = (id, val) => {
    const el = $(id);
    if (el) el.value = val != null && val !== "" ? String(val) : "";
  };
  set("transporte-ruta-veh-placa", veh.placa ?? veh.vehiculoPlaca);
  set("transporte-ruta-veh-marca", veh.marca ?? veh.vehiculoMarca);
  set("transporte-ruta-veh-modelo", veh.modelo ?? veh.vehiculoModelo);
  set("transporte-ruta-veh-tipo", veh.tipo ?? veh.vehiculoTipo);
  const matSel = $("transporte-ruta-carga-material");
  const matVal = String(car.material ?? car.cargaMaterial ?? "").trim();
  if (matSel && matVal && ![...matSel.options].some((o) => o.value === matVal)) {
    const o = document.createElement("option");
    o.value = matVal;
    o.textContent = `${matVal} (histórico)`;
    matSel.appendChild(o);
  }
  set("transporte-ruta-carga-material", matVal);
  if (car.pesoKg != null && car.pesoKg !== "") {
    set("transporte-ruta-carga-peso", car.pesoKg);
  } else set("transporte-ruta-carga-peso", "");
  if (car.unidades != null && car.unidades !== "") {
    set("transporte-ruta-carga-unidades", car.unidades);
  } else set("transporte-ruta-carga-unidades", "");
  const sel = $("transporte-ruta-carga-procesamiento");
  if (sel) {
    const p = String(car.procesamiento ?? "en_procesar");
    sel.value = ["en_procesar", "procesado", "sin_clasificar"].includes(p) ? p : "en_procesar";
  }
  queueMicrotask(() => actualizarPanelMetricasBodegaTransporte());
}

function setMsg(texto, esError = false) {
  const el = $("transporte-rutas-msg");
  if (!el) return;
  el.textContent = texto || "";
  el.style.color = esError ? "#faa" : "#9fdf9f";
  if (!texto) el.style.color = "#aaa";
}

function leerParadasDesdeDom() {
  const cont = $("transporte-rutas-paradas");
  if (!cont) return [];
  /** @type {{ orden: number, nombre: string, direccion: string, lat: number, lng: number, notas: string }[]} */
  const out = [];
  cont.querySelectorAll(".transporte-rutas-parada-fila").forEach((fila, i) => {
    const nombre = String(fila.querySelector(".trp-nombre")?.value ?? "").trim();
    const direccion = String(fila.querySelector(".trp-dir")?.value ?? "").trim();
    const notas = String(fila.querySelector(".trp-notas")?.value ?? "").trim();
    const lat = parseNum(fila.querySelector(".trp-lat")?.value);
    const lng = parseNum(fila.querySelector(".trp-lng")?.value);
    if (!nombre && lat == null && lng == null) return;
    out.push({
      orden: i + 1,
      nombre: nombre || `Parada ${i + 1}`,
      direccion,
      lat: lat ?? 0,
      lng: lng ?? 0,
      notas,
    });
  });
  return out.map((p, idx) => ({ ...p, orden: idx + 1 }));
}

function puntosRutaDesdeParadas(paradas) {
  return paradas
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0))
    .map((p) => ({ lat: p.lat, lng: p.lng }));
}

function agregarFilaParada(prefill = null) {
  const cont = $("transporte-rutas-paradas");
  if (!cont) return;
  const fila = document.createElement("div");
  fila.className = "transporte-rutas-parada-fila";
  fila.innerHTML = `
    <div class="trp-parada-head"><span class="trp-orden"></span><button type="button" class="trp-quitar" title="Quitar parada">✕</button></div>
    <label>Nombre <input type="text" class="trp-nombre" placeholder="Ej. Cliente norte" value="${esc(prefill?.nombre ?? "")}" /></label>
    <div class="trp-dir-row">
      <label>Dirección (autocompletar) <input type="text" class="trp-dir" placeholder="Calle, ciudad, Colombia…" value="${esc(prefill?.direccion ?? "")}" autocomplete="off" /></label>
      <button type="button" class="trp-buscar-dir">Buscar</button>
    </div>
    <ul class="trp-sugerencias" hidden></ul>
    <input type="hidden" class="trp-lat" value="${prefill?.lat != null ? esc(String(prefill.lat)) : ""}" />
    <input type="hidden" class="trp-lng" value="${prefill?.lng != null ? esc(String(prefill.lng)) : ""}" />
    <label>Notas <input type="text" class="trp-notas" placeholder="Opcional" value="${esc(prefill?.notas ?? "")}" /></label>
  `;
  const btn = fila.querySelector(".trp-quitar");
  btn?.addEventListener("click", () => {
    fila.remove();
    renumerarParadas();
  });
  cont.appendChild(fila);
  enlazarGeocodingFila(fila);
  renumerarParadas();
}

function renumerarParadas() {
  const cont = $("transporte-rutas-paradas");
  if (!cont) return;
  [...cont.querySelectorAll(".transporte-rutas-parada-fila")].forEach((fila, i) => {
    const sp = fila.querySelector(".trp-orden");
    if (sp) sp.textContent = `Parada ${i + 1}`;
  });
}

function limpiarParadasEditor() {
  const cont = $("transporte-rutas-paradas");
  if (cont) cont.innerHTML = "";
}

function nuevaRutaFormulario() {
  idEdicion = null;
  creadoPreservar = null;
  const idEl = $("transporte-ruta-docid");
  if (idEl) {
    idEl.value = "";
    idEl.placeholder = "(se genera al guardar nueva ruta)";
    idEl.readOnly = true;
  }
  const nom = $("transporte-ruta-nombre");
  if (nom) nom.value = "";
  const op = $("transporte-ruta-operador");
  if (op) op.value = "";
  const est = $("transporte-ruta-estado");
  if (est) est.value = "borrador";
  const not = $("transporte-ruta-notas");
  if (not) not.value = "";
  limpiarParadasEditor();
  aplicarVehiculoCargaAForm({}, {});
  agregarFilaParada();
  setMsg("Formulario listo: nueva ruta.", false);
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} data
 */
function cargarEnFormulario(id, data) {
  idEdicion = id;
  creadoPreservar = data.createdAt ?? null;
  const idEl = $("transporte-ruta-docid");
  if (idEl) {
    idEl.value = id;
    idEl.readOnly = true;
    idEl.placeholder = "";
  }
  const nom = $("transporte-ruta-nombre");
  if (nom) nom.value = String(data.nombre ?? "");
  const op = $("transporte-ruta-operador");
  if (op) op.value = String(data.operadorId ?? "");
  const est = $("transporte-ruta-estado");
  if (est) est.value = String(data.estado ?? "borrador");
  const not = $("transporte-ruta-notas");
  if (not) not.value = String(data.notasRuta ?? data.notas ?? "");
  aplicarVehiculoCargaAForm(data.vehiculo, data.carga);
  limpiarParadasEditor();
  const paradas = Array.isArray(data.paradas) ? data.paradas : [];
  if (paradas.length) {
    for (const p of paradas) {
      agregarFilaParada({
        nombre: p.nombre,
        direccion: p.direccion,
        lat: p.lat,
        lng: p.lng,
        notas: p.notas,
      });
    }
  } else {
    const pts = Array.isArray(data.puntosRuta) ? data.puntosRuta : [];
    if (pts.length) {
      pts.forEach((pt, i) => {
        const o = /** @type {Record<string, unknown>} */ (pt || {});
        agregarFilaParada({
          nombre: `Punto ${i + 1}`,
          lat: o.lat,
          lng: o.lng ?? o.lon,
        });
      });
    } else agregarFilaParada();
  }
  setMsg(`Editando ruta «${String(data.nombre || id)}».`, false);
}

/**
 * @param {import("firebase/firestore").QueryDocumentSnapshot[]} docs
 */
function pintarTablaRutas(docs) {
  const tb = $("transporte-rutas-tbody");
  if (!tb) return;
  if (!docs.length) {
    tb.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#888;padding:16px;">No hay documentos en <code>transporte</code>. Cree la primera ruta con el formulario.</td></tr>`;
    return;
  }
  const sorted = docs.slice().sort((a, b) => {
    const ta = a.data().updatedAt?.toMillis?.() ?? a.data().createdAt?.toMillis?.() ?? 0;
    const tb = b.data().updatedAt?.toMillis?.() ?? b.data().createdAt?.toMillis?.() ?? 0;
    return tb - ta;
  });
  tb.innerHTML = sorted
    .map((d) => {
      const x = d.data();
      const nPar = Array.isArray(x.paradas) ? x.paradas.length : (Array.isArray(x.puntosRuta) ? x.puntosRuta.length : 0);
      return `<tr data-id="${esc(d.id)}">
        <td><code style="font-size:0.78em;">${esc(d.id.slice(0, 12))}…</code></td>
        <td>${esc(String(x.nombre ?? "—"))}</td>
        <td><code>${esc(String(x.operadorId || "—"))}</code></td>
        <td><span class="trp-chip trp-estado-${esc(String(x.estado || "borrador"))}">${esc(String(x.estado ?? "—"))}</span></td>
        <td class="num">${nPar}</td>
        <td><button type="button" class="btnmnini trp-btn-cargar">Abrir</button>
            <button type="button" class="btnmnini trp-btn-sync" style="margin-left:4px;background:#2a4a6a;border-color:#4a6a8a;">→ Viaje activo</button></td>
      </tr>`;
    })
    .join("");

  tb.querySelectorAll("tr[data-id]").forEach((tr) => {
    const id = tr.getAttribute("data-id");
    if (!id) return;
    tr.querySelector(".trp-btn-cargar")?.addEventListener("click", () => {
      const docu = docs.find((z) => z.id === id);
      if (docu) cargarEnFormulario(id, docu.data());
    });
    tr.querySelector(".trp-btn-sync")?.addEventListener("click", () => {
      const docu = docs.find((z) => z.id === id);
      if (docu) void sincronizarAViajeActivo(id, docu.data());
    });
  });
}

/**
 * Copia puntosRuta al documento transporte_activos/{operadorId} para que el mapa en vivo lo muestre de inmediato.
 */
async function sincronizarAViajeActivo(idRuta, data) {
  const opId = String(data.operadorId ?? "").trim();
  if (!opId) {
    setMsg("Asigne un operario a la ruta antes de enviar al viaje activo.", true);
    return;
  }
  const paradas = Array.isArray(data.paradas) ? data.paradas : [];
  let puntos = puntosRutaDesdeParadas(
    paradas.length ? paradas : []
  );
  if (!puntos.length && Array.isArray(data.puntosRuta)) {
    puntos = data.puntosRuta
      .map((p) => {
        const o = /** @type {Record<string, unknown>} */ (p || {});
        const lat = Number(o.lat);
        const lng = Number(o.lng ?? o.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return { lat, lng };
      })
      .filter(Boolean);
  }
  if (!puntos.length) {
    setMsg("La ruta no tiene coordenadas válidas en las paradas.", true);
    return;
  }
  try {
    setMsg("Enviando ruta a transporte_activos…", false);
    const ref = doc(db, COLECCION_VIAJE_ACTIVO, opId);
    const veh = data.vehiculo && typeof data.vehiculo === "object" ? data.vehiculo : {};
    const car = data.carga && typeof data.carga === "object" ? data.carga : {};
    await setDoc(
      ref,
      {
        puntosRuta: puntos,
        rutaAsignadaId: idRuta,
        rutaNombre: String(data.nombre ?? ""),
        estado: "en_ruta",
        ultimaActualizacion: serverTimestamp(),
        vehiculo: {
          placa: String(veh.placa ?? ""),
          marca: String(veh.marca ?? ""),
          modelo: String(veh.modelo ?? ""),
          tipo: String(veh.tipo ?? ""),
        },
        carga: {
          material: String(car.material ?? ""),
          pesoKg: car.pesoKg ?? null,
          unidades: car.unidades ?? null,
          procesamiento: String(car.procesamiento ?? "en_procesar"),
        },
      },
      { merge: true }
    );
    setMsg(`Ruta enlazada a viaje activo del operario ${opId}.`, false);
  } catch (e) {
    console.error(e);
    setMsg(`Error al escribir viaje activo: ${e?.message || e}`, true);
  }
}

async function guardarRuta() {
  const nombre = String($("transporte-ruta-nombre")?.value ?? "").trim();
  if (!nombre) {
    setMsg("Indique un nombre para el recorrido.", true);
    return;
  }
  const operadorId = String($("transporte-ruta-operador")?.value ?? "").trim();
  const estado = String($("transporte-ruta-estado")?.value ?? "borrador");
  const notasRuta = String($("transporte-ruta-notas")?.value ?? "").trim();
  const paradas = leerParadasDesdeDom();
  if (!paradas.length) {
    setMsg("Añada al menos una parada con nombre o coordenadas.", true);
    return;
  }
  const coordsInvalidas = paradas.some(
    (p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || (p.lat === 0 && p.lng === 0)
  );
  if (coordsInvalidas) {
    setMsg("Revise lat/lng en cada parada (no pueden quedar ambas en 0 salvo que use solo nombres; use coordenadas reales para la app).", true);
    return;
  }

  const puntosRuta = puntosRutaDesdeParadas(paradas);
  const vehiculo = leerVehiculoDesdeDom();
  const carga = leerCargaDesdeDom();
  const payload = {
    nombre,
    operadorId,
    estado,
    notasRuta,
    paradas,
    puntosRuta,
    vehiculo,
    carga,
    tipoRecorrido: "repdimar_web",
    schemaVersion: 2,
    updatedAt: serverTimestamp(),
  };

  try {
    if (idEdicion) {
      const patch = { ...payload };
      if (creadoPreservar) patch.createdAt = creadoPreservar;
      await setDoc(doc(db, COLECCION_TRANSPORTE, idEdicion), patch, { merge: true });
      setMsg("Ruta actualizada y guardada en la nube.", false);
    } else {
      const refNuevo = await addDoc(collection(db, COLECCION_TRANSPORTE), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      idEdicion = refNuevo.id;
      creadoPreservar = null;
      const idEl = $("transporte-ruta-docid");
      if (idEl) {
        idEl.value = refNuevo.id;
        idEl.readOnly = true;
      }
      setMsg(`Ruta creada. ID del documento: ${refNuevo.id}`, false);
    }
  } catch (e) {
    console.error(e);
    setMsg(`Error al guardar: ${e?.message || e}`, true);
  }
}

async function eliminarRutaActual() {
  if (!idEdicion) {
    setMsg("Abra una ruta existente (tabla → Abrir) para poder eliminarla.", true);
    return;
  }
  if (!confirm(`¿Eliminar definitivamente la ruta ${idEdicion}?`)) return;
  try {
    await deleteDoc(doc(db, COLECCION_TRANSPORTE, idEdicion));
    setMsg("Documento eliminado.", false);
    nuevaRutaFormulario();
  } catch (e) {
    console.error(e);
    setMsg(`Error al eliminar: ${e?.message || e}`, true);
  }
}

function fmtKgTabla(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "—";
  return x.toLocaleString("es-ES", { maximumFractionDigits: 0 });
}

/**
 * Panel con las mismas magnitudes que la tabla de Bodega (venta en UI = 0).
 */
function actualizarPanelMetricasBodegaTransporte() {
  const sel = $("transporte-ruta-carga-material");
  const panel = $("transporte-ruta-bodega-metricas");
  if (!panel) return;
  const val = String(sel?.value ?? "").trim();
  if (!val) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  const map = globalThis.__repdimarTransporteBodegaMetricasPorMaterial;
  const row =
    map instanceof Map ? map.get(normalizarClaveMaterial(val)) : null;
  panel.hidden = false;
  if (!row) {
    panel.innerHTML = `<p style="margin:0;font-size:0.78rem;color:#aaa;">Sin fila de inventario para «${esc(val)}». Guarde en Bodega o revise el nombre.</p>`;
    return;
  }
  const met = row.metricas;
  panel.innerHTML = `
    <dl class="trp-bodega-metricas-dl">
      <dt>Kg producción</dt><dd>${fmtKgTabla(met.kgProduccion)}</dd>
      <dt>Kg entrada</dt><dd>${fmtKgTabla(met.kgEntrada)}</dd>
      <dt>Kg disponible</dt><dd>${fmtKgTabla(met.kgDisponible)}${
    met.usaGPersistido
      ? ' <span class="trp-bodega-g">(g en Firestore)</span>'
      : ""
  }</dd>
      <dt>Saldo (kg)</dt><dd>${fmtKgTabla(met.saldoKg)}</dd>
    </dl>
    <p class="trp-bodega-nota">Valores alineados con la vista <strong>Bodega</strong> (subcolección <code>bodega/…/registros</code> + ingresos). Si en Bodega hay «Kg → venta» sin guardar, el disponible real puede ser menor.</p>
  `;
  const pesoIn = $("transporte-ruta-carga-peso");
  if (pesoIn && !String(pesoIn.value).trim() && met.kgDisponible > 0) {
    pesoIn.value = String(Math.round(met.kgDisponible));
  }
}

async function cargarMaterialesBodegaSelect() {
  const sel = $("transporte-ruta-carga-material");
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML =
    '<option value="">— Elija material desde inventario bodega —</option>';

  /** @type {Map<string, { material: string, fila: object, metricas: ReturnType<typeof metricasFilaComoVistaBodega> }>} */
  const metricasMap = new Map();

  try {
    const { filas } = await cargarFilasInventarioBodegaMismaVista();
    for (const fila of filas) {
      const mat = String(fila.material ?? "").trim();
      if (!mat) continue;
      const metricas = metricasFilaComoVistaBodega(fila);
      const key = normalizarClaveMaterial(mat);
      metricasMap.set(key, { material: mat, fila, metricas });
    }
    globalThis.__repdimarTransporteBodegaMetricasPorMaterial = metricasMap;

    const ordenadas = [...filas].filter((r) => String(r.material ?? "").trim());
    for (const fila of ordenadas) {
      const mat = String(fila.material).trim();
      const met = metricasMap.get(normalizarClaveMaterial(mat))?.metricas;
      const disp = met ? Math.round(met.kgDisponible) : 0;
      const prod = met ? Math.round(met.kgProduccion) : 0;
      const o = document.createElement("option");
      o.value = mat;
      o.textContent = `${mat} · disp. ${disp} kg · prod. ${prod} kg`;
      sel.appendChild(o);
    }

    if (!ordenadas.length) {
      const o = document.createElement("option");
      o.value = "";
      o.disabled = true;
      o.textContent = "(Sin materiales: revise registros en bodega / ingresos)";
      sel.appendChild(o);
    }
    if (prev && [...sel.options].some((x) => x.value === prev)) sel.value = prev;
    actualizarPanelMetricasBodegaTransporte();
  } catch (e) {
    console.warn("transporte-rutas: materiales bodega", e);
    globalThis.__repdimarTransporteBodegaMetricasPorMaterial = new Map();
  }
}

function llenarSelectOperadores(docs) {
  const sel = $("transporte-ruta-operador");
  if (!sel) return;
  const v = sel.value;
  sel.innerHTML = `<option value="">— Sin asignar —</option>`;
  for (const d of docs) {
    const data = d.data();
    const nom = String(
      data.nombre ?? data.name ?? data.displayName ?? data.email ?? d.id
    ).trim();
    const o = document.createElement("option");
    o.value = d.id;
    o.textContent = `${nom.slice(0, 48)} (${d.id.slice(0, 8)}…)`;
    sel.appendChild(o);
  }
  if (v && [...sel.options].some((o) => o.value === v)) sel.value = v;
}

function initRutas() {
  if (!globalThis.__repdimarTransporteRutasGeoClose) {
    globalThis.__repdimarTransporteRutasGeoClose = true;
    document.addEventListener("click", (ev) => {
      const t = /** @type {Node} */ (ev.target);
      document.querySelectorAll(".transporte-rutas-parada-fila").forEach((fila) => {
        if (fila.contains(t)) return;
        const ul = fila.querySelector(".trp-sugerencias");
        if (ul) {
          ul.hidden = true;
          ul.innerHTML = "";
        }
      });
    });
  }

  $("transporte-rutas-btn-nueva")?.addEventListener("click", () => nuevaRutaFormulario());
  $("transporte-rutas-btn-guardar")?.addEventListener("click", () => void guardarRuta());
  $("transporte-rutas-btn-eliminar")?.addEventListener("click", () => void eliminarRutaActual());
  $("transporte-rutas-btn-add-parada")?.addEventListener("click", () => agregarFilaParada());

  $("transporte-ruta-carga-material")?.addEventListener("change", () =>
    actualizarPanelMetricasBodegaTransporte()
  );

  void (async () => {
    await cargarMaterialesBodegaSelect();
    nuevaRutaFormulario();
  })();

  /** Refresca materiales si cambia la colección bodega (debounce). */
  let debMatTimer = null;
  onSnapshot(
    collection(db, "bodega"),
    () => {
      clearTimeout(debMatTimer);
      debMatTimer = setTimeout(() => void cargarMaterialesBodegaSelect(), 900);
    },
    () => {}
  );

  onSnapshot(
    collection(db, COLECCION_OPERADORES),
    (snap) => {
      llenarSelectOperadores(snap.docs);
    },
    (err) => console.warn("operators (rutas):", err)
  );

  onSnapshot(
    collection(db, COLECCION_TRANSPORTE),
    (snap) => {
      pintarTablaRutas(snap.docs);
    },
    (err) => {
      console.error("transporte:", err);
      setMsg(
        `No se pudo leer la colección «${COLECCION_TRANSPORTE}»: ${err?.message || err}. Cree la colección y reglas de lectura/escritura en Firebase.`,
        true
      );
    }
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRutas);
} else {
  initRutas();
}
