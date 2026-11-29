// historial.js — tabla de registros de ingresos ordenada por fecha (reciente primero)
import {
  cargarMapaCategoriasPorId,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  leerCantidadDoc,
  leerPesoKg,
} from "./recoleccion.js?v=ctx1";
import { fechaDesdeCampoIngreso } from "./bodega-panel.js";
import { addDoc, collection, db, deleteDoc, doc, serverTimestamp, updateDoc } from "./firebase-init.js?v=actualiza2";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";
import { suscribirFirestoreAdministracion } from "./firestore-tiempo-real.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";

const STORAGE_KEY = "__repdimarHistorialOrdenado";
const FILAS_MAP_KEY = "__repdimarHistorialFilasPorId";
const IDS_SNAPSHOT_KEY = "__repdimarHistorialIdsSnapshot";

function parsearFechaTexto(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;

  const dmY = str.match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
  if (dmY) {
    const [, dd, mm, yyyy, hhmmss] = dmY;
    const t = hhmmss || "00:00:00";
    const d = new Date(`${yyyy}-${mm}-${dd}T${t}`);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  const yMd = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
  if (yMd) {
    const [, yyyy, mm, dd, hhmmss] = yMd;
    const t = hhmmss || "00:00:00";
    const d = new Date(`${yyyy}-${mm}-${dd}T${t}`);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  const conT = str.replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
  const d2 = new Date(conT);
  if (!Number.isNaN(d2.getTime())) return d2.getTime();

  const probe = Date.parse(str);
  if (!Number.isNaN(probe)) return probe;
  return null;
}

function timestampOrdenRegistro(data) {
  const fd = fechaDesdeCampoIngreso(data);
  if (fd instanceof Date && !Number.isNaN(fd.getTime())) return fd.getTime();
  let max = 0;
  for (const c of [data.j, data.k, data.d]) {
    const t = parsearFechaTexto(c);
    if (t != null && t > max) max = t;
  }
  return max;
}

/** Clave estable para no recrear filas al refrescar (Firestore path o huella). */
function claveEstableRegistro(data) {
  const p = data && data.__repdimarPath;
  if (typeof p === "string" && p.length > 0) return p;
  try {
    const o = { ...data };
    delete o.__repdimarPath;
    return (
      "h:" +
      timestampOrdenRegistro(data) +
      ":" +
      leerPesoKg(data) +
      ":" +
      leerCantidadDoc(data) +
      ":" +
      JSON.stringify(o).slice(0, 4000)
    );
  } catch {
    return (
      "x:" + timestampOrdenRegistro(data) + ":" + String(Math.random())
    );
  }
}

function fechaLegible(data, fd) {
  if (fd instanceof Date && !Number.isNaN(fd.getTime())) {
    return fd.toLocaleString("es-ES");
  }
  const cands = [data.j, data.k, data.d];
  for (const c of cands) {
    if (c != null && String(c).trim() !== "") return String(c).trim();
  }
  return "—";
}

function textoPlanoCampo(v) {
  if (v == null || v === "") return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "boolean") return v ? "Sí" : "";
  if (typeof v === "object") {
    if (typeof v.toDate === "function") return "";
    const nom = v.nombre ?? v.Nombre ?? v.name ?? v.label ?? v.titulo ?? v.direccion;
    if (typeof nom === "string" && nom.trim()) return nom.trim();
    if (typeof v.id === "string" && v.id.trim()) return v.id.trim();
  }
  return "";
}

function esNumeroTexto(s) {
  return s !== "" && !Number.isNaN(Number(s));
}

function fuentesContexto(data) {
  return [data, data?.__repdimarPadre, data?.registro, data?.datos, data?.data, data?.payload].filter(
    (o) => o && typeof o === "object"
  );
}

function leerClaveContexto(data, claves, permitirNumero) {
  for (const clave of claves) {
    const buscada = clave.toLowerCase();
    for (const src of fuentesContexto(data)) {
      for (const [k, v] of Object.entries(src)) {
        if (!k || k.startsWith("__") || k.toLowerCase() !== buscada) continue;
        const s = textoPlanoCampo(v);
        if (!s) continue;
        if (!permitirNumero && esNumeroTexto(s)) continue;
        if (IDS_RUTA_RESERVADOS.has(s.toLowerCase())) continue;
        return s;
      }
    }
  }
  return "";
}

const IDS_RUTA_RESERVADOS = new Set(["historial", "punto_pago", "material", "registros", "materiales"]);

function recolectorDesdeRegistro(data) {
  const directo = textoPlanoCampo(data?.__repdimarRecolector);
  if (directo && !IDS_RUTA_RESERVADOS.has(directo.toLowerCase())) return directo;
  const p = String(data?.__repdimarPath || "");
  const raiz = p.match(/^(?:ingresos_material|ingreos_material):raiz:(.+)$/);
  const nombre = (raiz ? raiz[1] : p.split("/").filter(Boolean)[1] || "").trim();
  if (!nombre || IDS_RUTA_RESERVADOS.has(nombre.toLowerCase())) return "";
  return nombre;
}

const CLAVES_ESTADO = [
  "estado",
  "estadoMaterial",
  "estadoProceso",
  "proceso",
  "procesoClave",
  "etapa",
  "fase",
  "situacion",
  "situacionMaterial",
  "destino",
];

function valorDeClave(src, clave) {
  if (!src || typeof src !== "object") return "";
  const buscada = clave.toLowerCase();
  for (const [k, v] of Object.entries(src)) {
    if (k.toLowerCase() !== buscada) continue;
    return textoPlanoCampo(v);
  }
  return "";
}

/** Estado del material en el propio documento: procesamiento, venta, bodega, etc. */
function estadoEnObjeto(src) {
  if (!src || typeof src !== "object") return "";
  for (const clave of CLAVES_ESTADO) {
    const s = valorDeClave(src, clave);
    if (!s || esNumeroTexto(s)) continue;
    return nombreProcesoDesdeTexto(s) || s;
  }
  for (const [k, v] of Object.entries(src)) {
    if (!k || k.startsWith("__")) continue;
    if (/fecha|date|time|peso|kg|material|categor|nombre|operador|recolector|ubicaci|direccion|sede/i.test(k)) continue;
    const s = textoPlanoCampo(v);
    if (!s || esNumeroTexto(s) || s.length > 48) continue;
    const nombre = nombreProcesoDesdeTexto(s);
    if (nombre) return nombre;
  }
  return "";
}

function textoEstadoRegistro(data) {
  return estadoEnObjeto(data) || estadoEnObjeto(data?.__repdimarPadre) || "—";
}

function textoUbicacionRegistro(data) {
  const s = leerClaveContexto(
    data,
    [
      "ubicacion",
      "ubicación",
      "ubicacionNombre",
      "lugar",
      "sede",
      "sedeNombre",
      "direccion",
      "dirección",
      "origen",
      "punto",
      "zona",
      "barrio",
      "h",
    ],
    true
  );
  return s || "—";
}

function textoOperadorRegistro(data) {
  const s = leerClaveContexto(
    data,
    [
      "operador",
      "operadorNombre",
      "nombreOperador",
      "operario",
      "recolector",
      "recolectorNombre",
      "nombreRecolector",
      "usuario",
      "i",
    ],
    false
  );
  return s || recolectorDesdeRegistro(data) || "—";
}

function formatoCantidad(n) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  const x = Number(n);
  return Number.isInteger(x) ? String(x) : x.toFixed(2);
}

function escapeCsvCampo(val) {
  const s = val == null ? "" : String(val);
  if (/[",\r\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function generarCsvFilas(registros, mapCat) {
  const headers = [
    "material_etiqueta",
    "peso_kg",
    "cantidad",
    "fecha_vista",
    "estado",
    "ubicacion",
    "operador",
  ];
  const lineas = [headers.join(",")];

  registros.forEach((data) => {
    const nom = etiquetaIngresoMaterial(data, mapCat);
    const kg = leerPesoKg(data);
    const qty = leerCantidadDoc(data);
    const fd = fechaDesdeCampoIngreso(data);
    const fechaTxt = fechaLegible(data, fd);
    const estado = textoEstadoRegistro(data);
    const ubicacion = textoUbicacionRegistro(data);
    const operador = textoOperadorRegistro(data);
    const fila = [
      escapeCsvCampo(nom),
      escapeCsvCampo(Number.isFinite(kg) ? kg : ""),
      escapeCsvCampo(Number.isFinite(Number(qty)) ? qty : ""),
      escapeCsvCampo(fechaTxt),
      escapeCsvCampo(estado === "—" ? "" : estado),
      escapeCsvCampo(ubicacion === "—" ? "" : ubicacion),
      escapeCsvCampo(operador === "—" ? "" : operador),
    ];
    lineas.push(fila.join(","));
  });

  return "\ufeff" + lineas.join("\r\n");
}

function descargarBlob(nombreBase, contenido, mime = "text/csv;charset=utf-8") {
  const blob = new Blob([contenido], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreBase.endsWith(".csv") ? nombreBase : `${nombreBase}.csv`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function obtenerMapCatActual() {
  return globalThis.__repdimarHistorialMapCat ?? new Map();
}

function obtenerRegistrosOrdenadosActual() {
  return globalThis[STORAGE_KEY] ?? [];
}

function indicesSeleccionados() {
  return Array.from(
    document.querySelectorAll(".historial-row-check:checked")
  ).map((el) => parseInt(el.getAttribute("data-idx"), 10));
}

function sincronizarCheckTodo() {
  const all = document.getElementById("historial-select-all");
  const rows = document.querySelectorAll(".historial-row-check");
  if (!all || rows.length === 0) return;
  let nChecked = 0;
  rows.forEach((cb) => {
    if (cb.checked) nChecked++;
  });
  all.checked = nChecked === rows.length && rows.length > 0;
  all.indeterminate = nChecked > 0 && nChecked < rows.length;
}

function actualizarBarraSeleccion() {
  const bar = document.getElementById("historial-consola-acciones");
  const msg = document.getElementById("historial-consola-acciones-msg");
  if (!bar || !msg) return;
  const idxs = indicesSeleccionados();
  const n = idxs.length;
  if (n === 0) {
    bar.classList.remove("visible");
    bar.setAttribute("aria-hidden", "true");
    return;
  }
  bar.classList.add("visible");
  bar.setAttribute("aria-hidden", "false");
  msg.textContent = `${n} registro${n === 1 ? "" : "s"} seleccionado${n === 1 ? "" : "s"}`;
}

function datosFilaHistorial(data, mapCat, idxDisplay) {
  const nom = etiquetaIngresoMaterial(data, mapCat);
  const kg = leerPesoKg(data);
  const qty = leerCantidadDoc(data);
  const fd = fechaDesdeCampoIngreso(data);
  const fechaTxt = fechaLegible(data, fd);
  const kgTxt = textoPesoDesdeKg(kg);
  return {
    nom,
    kgTxt,
    qtyTxt: formatoCantidad(qty),
    fechaTxt,
    est: textoEstadoRegistro(data),
    ubi: textoUbicacionRegistro(data),
    op: textoOperadorRegistro(data),
    idxDisplay: String(idxDisplay),
  };
}

function aplicarTextoFila(tr, d) {
  const celdas = tr.querySelectorAll("td");
  if (celdas.length < 9) return;
  celdas[1].textContent = d.idxDisplay;
  celdas[2].textContent = d.nom;
  celdas[3].textContent = d.kgTxt;
  celdas[4].textContent = d.qtyTxt;
  celdas[5].textContent = d.fechaTxt;
  celdas[6].textContent = d.est;
  celdas[7].textContent = d.ubi;
  celdas[8].textContent = d.op;
  const cb = celdas[0].querySelector("input");
  if (cb) cb.setAttribute("data-idx", String(Number(d.idxDisplay) - 1));
}

function crearTrHistorial(regId, data, mapCat, idxDisplay, animarHighlight) {
  const tr = document.createElement("tr");
  tr.dataset.regId = regId;

  const tdCh = document.createElement("td");
  tdCh.className = "check-col";
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.className = "historial-row-check";
  cb.setAttribute("data-idx", String(idxDisplay));
  tdCh.appendChild(cb);
  tr.appendChild(tdCh);

  for (let k = 0; k < 8; k++) {
    const td = document.createElement("td");
    if (k === 0 || k === 2 || k === 3) td.className = "num";
    if (k === 1) td.className = "material-col";
    tr.appendChild(td);
  }

  const dfin = datosFilaHistorial(data, mapCat, idxDisplay + 1);
  aplicarTextoFila(tr, dfin);

  if (animarHighlight) tr.classList.add("historial-fila-nueva");
  return tr;
}

/** Crea tabla + listeners una sola vez; conserva DOM entre refrescos. */
function asegurarCapaHistorial(salida) {
  globalThis.__repdimarHistorialMapCat =
    globalThis.__repdimarHistorialMapCat ?? new Map();

  let table = document.getElementById("historial-consola-tabla");
  if (table) {
    return document.getElementById("historial-consola-tbody");
  }

  salida.innerHTML = "";
  salida.className = "historial-consola-scroll";

  table = document.createElement("table");
  table.className = "historial-consola-tabla";
  table.id = "historial-consola-tabla";

  const thead = document.createElement("thead");
  const thr = document.createElement("tr");
  const thCh = document.createElement("th");
  thCh.className = "check-col";
  const chkAll = document.createElement("input");
  chkAll.type = "checkbox";
  chkAll.id = "historial-select-all";
  chkAll.title = "Seleccionar o quitar todos";
  thCh.appendChild(chkAll);
  thr.appendChild(thCh);

  const heads = [
    "#",
    "Material",
    "Peso",
    "Cant.",
    "Fecha",
    "Estado",
    "Ubicación",
    "Operador",
  ];
  heads.forEach((txt) => {
    const th = document.createElement("th");
    if (txt === "#" || txt === "Peso" || txt === "Cant.") th.className = "num";
    th.textContent = txt;
    thr.appendChild(th);
  });
  thead.appendChild(thr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  tbody.id = "historial-consola-tbody";
  table.appendChild(tbody);

  salida.appendChild(table);

  if (!globalThis.__repdimarHistorialTablaEnlaces) {
    globalThis.__repdimarHistorialTablaEnlaces = true;
    chkAll.addEventListener("change", () => {
      const marca = chkAll.checked;
      document.querySelectorAll(".historial-row-check").forEach((c) => {
        c.checked = marca;
      });
      sincronizarCheckTodo();
      actualizarBarraSeleccion();
    });
    tbody.addEventListener("change", (ev) => {
      if (!ev.target.classList?.contains("historial-row-check")) return;
      sincronizarCheckTodo();
      actualizarBarraSeleccion();
    });
  }

  return tbody;
}

/**
 * Actualiza solo filas que cambian; mantiene scroll y estado de checkbox.
 */
function sincronizarTablaHistorial(salida, ordenados, mapCat) {
  globalThis.__repdimarHistorialMapCat = mapCat;
  globalThis[STORAGE_KEY] = ordenados;

  const scrollEl = salida;
  const prevH = scrollEl.scrollHeight;
  const prevT = scrollEl.scrollTop;

  const tbody = asegurarCapaHistorial(salida);
  const idsOrdenados = ordenados.map((d) => claveEstableRegistro(d));
  const idsAhoraSet = new Set(idsOrdenados);

  /** @type {Map<string, HTMLTableRowElement>} */
  const filasPorId = globalThis[FILAS_MAP_KEY] ?? new Map();
  globalThis[FILAS_MAP_KEY] = filasPorId;

  const idsAntes = globalThis[IDS_SNAPSHOT_KEY] ?? new Set();
  const hayHistorialPrevio =
    idsAntes instanceof Set && idsAntes.size > 0;

  for (const [id] of [...filasPorId.entries()]) {
    if (!idsAhoraSet.has(id)) {
      filasPorId.delete(id);
    }
  }

  idsOrdenados.forEach((id, i) => {
    const data = ordenados[i];
    let tr = filasPorId.get(id);
    const esNuevo = !filasPorId.has(id);
    /* primera carga: idsAntes vacío → sin animación masiva · luego solo filas realmente nuevas */
    const marcaFlash = hayHistorialPrevio && esNuevo;

    if (!tr) {
      tr = crearTrHistorial(id, data, mapCat, i, marcaFlash);
      filasPorId.set(id, tr);
      if (!marcaFlash) tr.classList.remove("historial-fila-nueva");
    } else {
      aplicarTextoFila(tr, datosFilaHistorial(data, mapCat, i + 1));
      const cb = tr.querySelector(".historial-row-check");
      if (cb) cb.setAttribute("data-idx", String(i));
    }

    const finFlash = () => tr.classList.remove("historial-fila-nueva");
    if (marcaFlash) tr.addEventListener("animationend", finFlash, { once: true });
  });

  const fragment = document.createDocumentFragment();
  idsOrdenados.forEach((id) => {
    const tr = filasPorId.get(id);
    if (tr) fragment.appendChild(tr);
  });
  tbody.replaceChildren(fragment);

  globalThis[IDS_SNAPSHOT_KEY] = new Set(idsOrdenados);

  sincronizarCheckTodo();
  actualizarBarraSeleccion();

  requestAnimationFrame(() => {
    /* Primera carga: prevH era mensaje corto · la compensación lleva scroll al final · mostrar desde el 1.er registro (más reciente). */
    if (!hayHistorialPrevio) {
      scrollEl.scrollTop = 0;
      return;
    }
    const dAlt = scrollEl.scrollHeight - prevH;
    if (Math.abs(dAlt) > 0.5)
      scrollEl.scrollTop = Math.max(0, prevT + dAlt);
  });
}

function mostrarVacíoHistorial(salida, texto) {
  globalThis[FILAS_MAP_KEY] = new Map();
  globalThis[IDS_SNAPSHOT_KEY] = new Set();
  salida.innerHTML = "";
  salida.className = "historial-consola-scroll vacio-msg";
  salida.textContent = texto;
}

function enlazarBotonesCsvUnaVez() {
  if (globalThis.__repdimarHistorialCsvEnlaces) return;
  globalThis.__repdimarHistorialCsvEnlaces = true;

  document.getElementById("historial-descargar-csv")?.addEventListener("click", () => {
    const ord = obtenerRegistrosOrdenadosActual();
    const mapCat = obtenerMapCatActual();
    const idxs = [...new Set(indicesSeleccionados())].sort((a, b) => a - b);
    if (!idxs.length || !ord.length) return;

    const elegidos = idxs.map((i) => ord[i]).filter(Boolean);
    const csv = generarCsvFilas(elegidos, mapCat);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    descargarBlob(`repdimar-historial-ingresos-${stamp}.csv`, csv);
  });

  document.getElementById("historial-limpiar-seleccion")?.addEventListener("click", () => {
    document.querySelectorAll(".historial-row-check").forEach((c) => {
      c.checked = false;
    });
    const all = document.getElementById("historial-select-all");
    if (all) {
      all.checked = false;
      all.indeterminate = false;
    }
    actualizarBarraSeleccion();
  });
}

async function pintarHistorialConsola() {
  const salida = document.getElementById("historial-consola-salida");
  const meta = document.getElementById("historial-consola-meta");
  if (!salida) return;

  const yaTieneCapaTabla =
    salida.querySelector("#historial-consola-tabla") != null;

  if (!yaTieneCapaTabla && meta && !/^Error/.test(meta.textContent.trim())) {
    meta.textContent = "Cargando información…";
    salida.className = "historial-consola-scroll vacio-msg";
    salida.textContent = "> cargando información…";
  }

  try {
    const [registros, mapCat] = await Promise.all([
      coleccionarRegistrosIngresosMaterial(),
      cargarMapaCategoriasPorId(),
    ]);

    const ahora = new Date().toLocaleString("es-ES");
    if (meta)
      meta.textContent = `[${ahora}] ${registros.length} registro(s)`;

    if (registros.length === 0) {
      mostrarVacíoHistorial(salida, "> Sin registros.");
      actualizarBarraSeleccion();
      return;
    }

    const ordenados = [...registros].sort(
      (a, b) => timestampOrdenRegistro(b) - timestampOrdenRegistro(a)
    );

    salida.className = "historial-consola-scroll";
    sincronizarTablaHistorial(salida, ordenados, mapCat);
  } catch (err) {
    const msg = err?.message || String(err);
    if (meta) meta.textContent = `Error al cargar · ${msg}`;
    console.error("historial ingresos:", err);
    if (!salida.querySelector("#historial-consola-tabla")) {
      salida.className = "historial-consola-scroll vacio-msg";
      salida.textContent = `> ERROR: ${msg}`;
    }
  }
}

const PROCESOS_MATERIAL = [
  ["experimentacion", "Experimentación"],
  ["recoleccion", "Recolección"],
  ["clasificacion", "Clasificación"],
  ["bodega", "Bodega"],
  ["procesamiento", "Procesamiento"],
  ["venta", "Venta"],
  ["transporte", "Transporte"],
];

function claveProceso(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

function nombreProcesoDesdeTexto(raw) {
  const c = claveProceso(raw);
  if (!c || c.length > 40) return "";
  const exacto = PROCESOS_MATERIAL.find(([id]) => id === c);
  if (exacto) return exacto[1];
  const alias = [
    ["experiment", "Experimentación"],
    ["recolecc", "Recolección"],
    ["clasific", "Clasificación"],
    ["bodega", "Bodega"],
    ["almacen", "Bodega"],
    ["proces", "Procesamiento"],
    ["venta", "Venta"],
    ["vendid", "Venta"],
    ["transport", "Transporte"],
  ];
  for (const [frag, nombre] of alias) {
    if (c.includes(frag)) return nombre;
  }
  return "";
}

function textoProceso(data) {
  const texto = textoEstadoRegistro(data);
  return texto === "—" ? "" : texto;
}

function esExperimental(data) {
  return claveProceso(textoProceso(data)).includes("experiment");
}

function decirOps(texto) {
  const el = document.getElementById("historial-ops-estado");
  if (el) el.textContent = texto;
}

function exigirOnline() {
  if (estaRepdimarOnline()) return true;
  decirOps("Pasa a Online para guardar cambios en la base.");
  return false;
}

function refDesdeRegistro(data) {
  const p = String(data?.__repdimarPath || "");
  const raiz = p.match(/^(ingresos_material|ingreos_material):raiz:(.+)$/);
  if (raiz) return doc(db, raiz[1], raiz[2]);
  if (p.includes("/")) return doc(db, p);
  return null;
}

function registrosMarcados() {
  if (!document.getElementById("historial-consola-salida")) return [];
  const ord = obtenerRegistrosOrdenadosActual();
  return [...new Set(indicesSeleccionados())].map((i) => ord[i]).filter(Boolean);
}

async function registrosDisponibles() {
  const marcados = registrosMarcados();
  if (marcados.length || document.getElementById("historial-consola-salida")) return marcados;
  return coleccionarRegistrosIngresosMaterial();
}

function asegurarEstiloOps() {
  if (document.getElementById("historial-ops-estilo")) return;
  const estilo = document.createElement("style");
  estilo.id = "historial-ops-estilo";
  estilo.textContent = `
    .historial-ops { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 12px; background:#101810; border:1px solid #1e6b2e; border-radius:8px; }
    .historial-ops button { background:#087c0e; color:#fff; border:0; border-radius:6px; padding:8px 14px; cursor:pointer; font:inherit; font-size:.82rem; font-weight:650; }
    .historial-ops button.peligro { background:#8d1d1d; }
    #historial-ops-estado { margin:0; flex:1 1 220px; color:#b7d8c4; font-size:.78rem; }
    .historial-dlg { width:min(520px, calc(100vw - 24px)); border:1px solid #2c4034; border-radius:14px; background:#121814; color:#f3fff6; padding:16px; }
    .historial-dlg::backdrop { background:rgba(0,0,0,.55); }
    .historial-dlg h3 { margin:0 0 8px; }
    .historial-dlg p { margin:0 0 10px; color:#d7efe0; font-size:.88rem; }
    .historial-dlg label { display:grid; gap:4px; margin:0 0 10px; font-size:.78rem; color:#c9e0d2; }
    .historial-dlg input, .historial-dlg select { width:100%; box-sizing:border-box; border:1px solid #3a3a3a; border-radius:8px; background:#0e0e0e; color:#f4f4f4; padding:8px 10px; font:inherit; }
    .historial-dlg-acciones { display:flex; gap:8px; justify-content:flex-end; }
    .historial-dlg-acciones button { border:0; border-radius:8px; background:#087c0e; color:#fff; padding:8px 12px; cursor:pointer; font:inherit; }
    .historial-dlg-acciones button[value="cancel"] { background:#2a2a2a; }
    .historial-lista { max-height:240px; overflow:auto; display:grid; gap:6px; margin:0 0 10px; }
    .historial-lista label { display:flex; gap:8px; align-items:center; margin:0; }
  `;
  document.head.appendChild(estilo);
}

function dialogoBase(id, titulo, cuerpo) {
  let dlg = document.getElementById(id);
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "historial-dlg";
    document.body.appendChild(dlg);
  }
  if (dlg.open) dlg.close();
  dlg.innerHTML = `<h3>${titulo}</h3>${cuerpo}<div class="historial-dlg-acciones"><button type="button" value="cancel">Cancelar</button><button type="button" value="ok">Guardar</button></div>`;
  dlg.querySelector('[value="cancel"]').onclick = () => dlg.close("cancel");
  return dlg;
}

function opcionesProceso(seleccion) {
  return PROCESOS_MATERIAL.map(
    ([clave, nombre]) => `<option value="${clave}"${clave === seleccion ? " selected" : ""}>${nombre}</option>`
  ).join("");
}

function etiquetaProceso(clave) {
  return PROCESOS_MATERIAL.find(([id]) => id === clave)?.[1] || clave;
}

async function borrarRegistros(lista) {
  const refs = lista.map(refDesdeRegistro).filter(Boolean);
  if (!refs.length) throw new Error("Esos registros no tienen una ruta para borrar.");
  for (let i = 0; i < refs.length; i += 20) {
    await Promise.all(refs.slice(i, i + 20).map((ref) => deleteDoc(ref)));
  }
}

async function purgarExperimentacion() {
  if (!exigirOnline()) return;
  const base = document.getElementById("historial-consola-salida")
    ? registrosMarcados()
    : await coleccionarRegistrosIngresosMaterial();
  const fuente = base.length ? base : await coleccionarRegistrosIngresosMaterial();
  const experimentales = fuente.filter(esExperimental);
  if (!experimentales.length) {
    decirOps("No hay materiales en experimentación. Reordénalos a Experimentación antes de purgar.");
    return;
  }
  const ok = confirm(
    `Se van a purgar ${experimentales.length} material${experimentales.length === 1 ? "" : "es"} de experimentación. No cuentan como ingreso ni como gasto y se pueden perder. ¿Continuar?`
  );
  if (!ok) return;
  await borrarRegistros(experimentales);
  decirOps(`Purga lista: ${experimentales.length} material${experimentales.length === 1 ? "" : "es"} de experimentación.`);
  if (document.getElementById("historial-consola-salida")) await pintarHistorialConsola();
}

async function reordenarMateriales() {
  if (!exigirOnline()) return;
  const enTabla = Boolean(document.getElementById("historial-consola-salida"));
  const marcados = registrosMarcados();
  if (enTabla && !marcados.length) {
    decirOps("Selecciona los materiales que quieres reordenar.");
    return;
  }
  const lista = enTabla ? marcados : await coleccionarRegistrosIngresosMaterial();
  if (!lista.length) {
    decirOps("No hay materiales para reordenar.");
    return;
  }
  asegurarEstiloOps();
  const dlg = dialogoBase(
    "historial-dlg-reordenar",
    "Reordenar proceso",
    `<p>El material pasa al proceso que elijas. Por ejemplo, de venta a procesamiento.</p>
     <label>Nuevo proceso<select id="historial-proceso-destino">${opcionesProceso("procesamiento")}</select></label>
     <div id="historial-lista-reordenar" class="historial-lista"></div>`
  );
  const caja = dlg.querySelector("#historial-lista-reordenar");
  if (caja) {
    caja.hidden = enTabla;
    caja.replaceChildren();
    if (!enTabla) {
      lista.forEach((data, i) => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = true;
        input.dataset.idx = String(i);
        label.append(input, document.createTextNode(`${etiquetaIngresoMaterial(data, obtenerMapCatActual())} · ${textoProceso(data) || "Sin proceso"}`));
        caja.appendChild(label);
      });
    }
  }
  const aplicar = async () => {
    const destino = dlg.querySelector("#historial-proceso-destino")?.value || "procesamiento";
    const elegidos = enTabla
      ? lista
      : [...caja.querySelectorAll("input:checked")].map((input) => lista[Number(input.dataset.idx)]).filter(Boolean);
    dlg.close("ok");
    if (!elegidos.length) {
      decirOps("No elegiste materiales.");
      return;
    }
    const nombre = etiquetaProceso(destino);
    await Promise.all(
      elegidos.map(async (data) => {
        const ref = refDesdeRegistro(data);
        if (!ref) return;
        const parche = { proceso: nombre, procesoClave: destino, etapa: nombre };
        if (typeof data.g === "string" && data.g.trim() && Number.isNaN(Number(data.g))) parche.g = nombre;
        await updateDoc(ref, parche);
      })
    );
    decirOps(`${elegidos.length} material${elegidos.length === 1 ? "" : "es"} ahora en ${nombre}.`);
    if (enTabla) await pintarHistorialConsola();
  };
  dlg.querySelector('[value="ok"]').onclick = () => {
    void aplicar().catch((e) => decirOps(e?.message || "No se pudo reordenar."));
  };
  dlg.showModal();
}

async function ingresarMaterial() {
  if (!exigirOnline()) return;
  asegurarEstiloOps();
  const mapCat = document.getElementById("historial-consola-salida")
    ? obtenerMapCatActual()
    : await cargarMapaCategoriasPorId();
  const opciones = [...mapCat.values()]
    .filter(Boolean)
    .map((nombre) => `<option value="${String(nombre).replace(/"/g, "&quot;")}"></option>`)
    .join("");
  const dlg = dialogoBase(
    "historial-dlg-ingresar",
    "Ingresar material",
    `<p>Los datos se guardan en ingresos de material.</p>
     <label>Material<input id="historial-ing-material" list="historial-ing-materiales" required /></label>
     <datalist id="historial-ing-materiales">${opciones}</datalist>
     <label>Peso (g)<input id="historial-ing-peso" type="number" min="0" step="1" /></label>
     <label>Cantidad<input id="historial-ing-cantidad" type="number" min="0" step="1" value="1" /></label>
     <label>Ubicación<input id="historial-ing-ubicacion" /></label>
     <label>Operador<input id="historial-ing-operador" /></label>
     <label>Proceso<select id="historial-ing-proceso">${opcionesProceso("recoleccion")}</select></label>`
  );
  dlg.querySelector('[value="ok"]').onclick = async () => {
    const material = String(dlg.querySelector("#historial-ing-material")?.value || "").trim();
    const gramos = Number(dlg.querySelector("#historial-ing-peso")?.value);
    const peso = gramos / 1000;
    const cantidad = Number(dlg.querySelector("#historial-ing-cantidad")?.value || 0);
    const ubicacion = String(dlg.querySelector("#historial-ing-ubicacion")?.value || "").trim();
    const operador = String(dlg.querySelector("#historial-ing-operador")?.value || "").trim();
    const proceso = dlg.querySelector("#historial-ing-proceso")?.value || "recoleccion";
    if (!material) {
      decirOps("Escribe el material.");
      return;
    }
    if (!Number.isFinite(gramos) || gramos < 0) {
      decirOps("Escribe el peso en gramos.");
      return;
    }
    const ahora = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const fechaTxt = `${pad(ahora.getDate())}-${pad(ahora.getMonth() + 1)}-${ahora.getFullYear()} ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}:${pad(ahora.getSeconds())}`;
    const nombre = etiquetaProceso(proceso);
    try {
      await addDoc(collection(db, "ingresos_material", "historial", "material"), {
        c: material,
        material,
        categoria: material,
        b: peso,
        f: peso,
        peso,
        kg: peso,
        g: cantidad,
        cantidad,
        h: ubicacion,
        i: operador,
        j: fechaTxt,
        fecha: ahora.toISOString(),
        proceso: nombre,
        procesoClave: proceso,
        etapa: nombre,
        origen: "historial",
        creadoEn: serverTimestamp(),
      });
      dlg.close("ok");
      decirOps(`Material ${material} ingresado en ${nombre}.`);
      if (document.getElementById("historial-consola-salida")) await pintarHistorialConsola();
    } catch (e) {
      decirOps(e?.message || "No se pudo ingresar el material.");
    }
  };
  dlg.showModal();
}

async function eliminarMateriales() {
  if (!exigirOnline()) return;
  const enTabla = Boolean(document.getElementById("historial-consola-salida"));
  const marcados = registrosMarcados();
  if (enTabla && !marcados.length) {
    decirOps("Selecciona los registros que quieres eliminar.");
    return;
  }
  const lista = enTabla ? marcados : await coleccionarRegistrosIngresosMaterial();
  if (!lista.length) {
    decirOps("No hay registros para eliminar.");
    return;
  }
  let elegidos = lista;
  if (!enTabla) {
    asegurarEstiloOps();
    const dlg = dialogoBase(
      "historial-dlg-eliminar",
      "Eliminar registros",
      `<p>Se borran por completo de la base de datos.</p><div id="historial-lista-eliminar" class="historial-lista"></div>`
    );
    const caja = dlg.querySelector("#historial-lista-eliminar");
    caja?.replaceChildren();
    lista.forEach((data, i) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.idx = String(i);
      label.append(input, document.createTextNode(etiquetaIngresoMaterial(data, obtenerMapCatActual())));
      caja?.appendChild(label);
    });
    const eleccion = await new Promise((resolver) => {
      dlg.querySelector('[value="ok"]').onclick = () => {
        const tomados = [...caja.querySelectorAll("input:checked")].map((input) => lista[Number(input.dataset.idx)]).filter(Boolean);
        dlg.close("ok");
        resolver(tomados);
      };
      dlg.querySelector('[value="cancel"]').onclick = () => {
        dlg.close("cancel");
        resolver([]);
      };
      dlg.showModal();
    });
    if (!eleccion.length) {
      decirOps("No elegiste registros.");
      return;
    }
    elegidos = eleccion;
  }
  const ok = confirm(
    `Se eliminarán ${elegidos.length} registro${elegidos.length === 1 ? "" : "s"} por completo de la base de datos. No se pueden recuperar. ¿Continuar?`
  );
  if (!ok) return;
  await borrarRegistros(elegidos);
  decirOps(`Eliminación lista: ${elegidos.length} registro${elegidos.length === 1 ? "" : "s"}.`);
  if (enTabla) await pintarHistorialConsola();
}

function enlazarOperacionesMaterial() {
  if (!document.getElementById("historial-purgar") || globalThis.__repdimarHistorialOps) return;
  globalThis.__repdimarHistorialOps = true;
  asegurarEstiloOps();
  document.getElementById("historial-purgar")?.addEventListener("click", () => {
    void purgarExperimentacion().catch((e) => decirOps(e?.message || "No se pudo purgar."));
  });
  document.getElementById("historial-reordenar")?.addEventListener("click", () => {
    void reordenarMateriales().catch((e) => decirOps(e?.message || "No se pudo reordenar."));
  });
  document.getElementById("historial-ingresar")?.addEventListener("click", () => {
    void ingresarMaterial().catch((e) => decirOps(e?.message || "No se pudo ingresar."));
  });
  document.getElementById("historial-eliminar")?.addEventListener("click", () => {
    void eliminarMateriales().catch((e) => decirOps(e?.message || "No se pudo eliminar."));
  });
}

document.addEventListener("DOMContentLoaded", () => {
  enlazarOperacionesMaterial();
  if (!document.getElementById("historial-consola-salida")) return;
  enlazarBotonesCsvUnaVez();
  pintarHistorialConsola().catch(console.error);
  suscribirFirestoreAdministracion(() => pintarHistorialConsola(), {
    debounceMs: 250,
  });
});
