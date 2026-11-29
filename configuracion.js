/**
 * Ajustes globales y precios por kg por categoría (`categorias`).
 * Documento único Firestore: `config_repdimar/ajustes`
 */
import {
  auth,
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  onAuthStateChanged,
  setDoc,
  serverTimestamp,
  waitForPendingWrites,
} from "./firebase-init.js?v=actualiza2";

const COLECCION_CONFIG = "config_repdimar";
const DOC_AJUSTES = "ajustes";
const COLECCION_CATEGORIAS = "categorias";

function $(id) {
  return document.getElementById(id);
}

function setTexto(el, s) {
  if (!el) return;
  el.textContent = s == null ? "" : String(s);
}

function mostrarErrorCfg(msg) {
  const el = $("cfg-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

function logEstado(msg) {
  setTexto($("cfg-estado"), msg);
}

/** @type {Record<string, unknown> | null} */
let datosAjustesCache = null;

function nombreCategoriaDesdeDoc(d) {
  const x = d.data() || {};
  return String(x.nombre ?? x.Nombre ?? x.name ?? x.titulo ?? "").trim() || d.id;
}

function leerNumSeguro(v) {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : 0;
}

function leerEnteroSeguro(v, def, min, max) {
  const n = parseInt(String(v ?? "").trim(), 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function cargarAjustesDesdeServidor() {
  const ref = doc(db, COLECCION_CONFIG, DOC_AJUSTES);
  let snap;
  try {
    snap = await getDocFromServer(ref);
  } catch {
    snap = await getDoc(ref);
  }
  datosAjustesCache = snap.exists() ? snap.data() || {} : {};
  return datosAjustesCache;
}

function rellenarFormularioSistema(data) {
  const d = data && typeof data === "object" ? data : {};

  const org = $("cfg-org-nombre");
  const tit = $("cfg-sitio-titulo");
  const ms = $("cfg-moneda-simbolo");
  const mc = $("cfg-moneda-codigo");
  const dec = $("cfg-decimales-peso");
  const zh = $("cfg-zona-horaria");
  const msg = $("cfg-mensaje-app");
  const ay = $("cfg-url-ayuda");
  const ac = $("cfg-api-base-url");
  const uq = $("cfg-usar-queries-cache");

  if (org) org.value = String(d.nombreOrganizacion ?? "").trim();
  if (tit) tit.value = String(d.sitioTitulo ?? "").trim();
  if (ms) ms.value = String(d.monedaSimbolo ?? "$").trim() || "$";
  if (mc) mc.value = String(d.monedaCodigo ?? "COP").trim() || "COP";
  if (dec) dec.value = String(d.decimalesMostrarPeso ?? 2);
  if (zh) zh.value = String(d.zonaHoraria ?? "America/Bogota").trim() || "America/Bogota";
  if (msg) msg.value = String(d.mensajeParaOperariosApp ?? "").trim();
  if (ay) ay.value = String(d.urlAyudaExterna ?? "").trim();
  if (ac) ac.value = String(d.apiBaseUrlApp ?? "").trim();
  if (uq instanceof HTMLInputElement) uq.checked = Boolean(d.appPreferirFirestoreCache ?? false);
}

function pintarTablaPrecios(categoriasDocs, preciosPorKgRaw) {
  const tbody = $("cfg-tabla-precios-body");
  if (!tbody) return;

  /** @type {Record<string, number>} */
  const precios =
    preciosPorKgRaw && typeof preciosPorKgRaw === "object" && !Array.isArray(preciosPorKgRaw)
      ? /** @type {Record<string, number>} */ (preciosPorKgRaw)
      : {};

  tbody.innerHTML = "";

  const docs = categoriasDocs || [];
  if (!docs.length) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="cfg-muted">No hay categorías en el catálogo. Añádelas desde administración o la carga inicial del sistema.</td></tr>';
    return;
  }

  const ordenados = [...docs].sort((a, b) =>
    nombreCategoriaDesdeDoc(a).localeCompare(nombreCategoriaDesdeDoc(b), "es", { sensitivity: "base" })
  );

  for (const d of ordenados) {
    const nombre = nombreCategoriaDesdeDoc(d);
    const pid = String(d.id);
    const desdeMaterial = Number(d.data()?.tarifaCompra);
    const valorNum = Number.isFinite(desdeMaterial) && desdeMaterial > 0 ? desdeMaterial : Number(precios[pid]);
    const muestra = Number.isFinite(valorNum) && valorNum > 0 ? String(valorNum) : "";

    const tr = document.createElement("tr");
    const escNom = escapeHtml(nombre);
    const escPid = escapeHtml(pid);
    tr.innerHTML = `
      <td class="cfg-celda-nombre">${escNom}</td>
      <td><code>${escPid}</code></td>
      <td><input type="number" inputmode="decimal" step="any" min="0" class="cfg-inp cfg-precio-kg"
          data-categoria-id="${escPid}" value="${escapeHtml(muestra)}" aria-label="Tarifa compra por kg ${escNom}"/></td>
    `;
    tbody.appendChild(tr);
  }
}

function recogerPreciosPorKgDesdeDom() {
  /** @type {Record<string, number>} */
  const out = {};
  document.querySelectorAll(".cfg-precio-kg").forEach((el) => {
    if (!(el instanceof HTMLInputElement)) return;
    const cid = String(el.dataset.categoriaId ?? "").trim();
    if (!cid) return;
    const n = leerNumSeguro(el.value);
    out[cid] = n <= 0 ? 0 : n;
  });
  return out;
}

async function inicializarPaginaConfig() {
  mostrarErrorCfg("");
  logEstado("Cargando ajustes…");

  try {
    const aj = await cargarAjustesDesdeServidor();
    const catSnap = await getDocs(collection(db, COLECCION_CATEGORIAS));

    rellenarFormularioSistema(aj || {});
    pintarTablaPrecios(catSnap.docs, aj?.preciosPorKg ?? {});

    logEstado(
      `${catSnap.size} categorías listas. Pulsa «Guardar» en el bloque que hayas modificado (tarifas, sitio o app).`
    );
  } catch (e) {
    console.error(e);
    mostrarErrorCfg(e?.message || String(e));
    logEstado("Error al cargar (comprueba red o permisos de acceso).");
    pintarTablaPrecios([], {});
    rellenarFormularioSistema({});
  }
}

async function guardarAjustesSistema() {
  mostrarErrorCfg("");
  if (!auth.currentUser) {
    mostrarErrorCfg("Inicia sesión para guardar.");
    return;
  }

  logEstado("Guardando sitio y app…");
  try {
    const nombreOrganizacion = String($("cfg-org-nombre")?.value ?? "").trim();
    const sitioTitulo = String($("cfg-sitio-titulo")?.value ?? "").trim();
    const monedaSimbolo = String($("cfg-moneda-simbolo")?.value ?? "$").trim() || "$";
    const monedaCodigo = String($("cfg-moneda-codigo")?.value ?? "COP")
      .trim()
      .toUpperCase()
      .slice(0, 8) || "COP";
    const decimalesMostrarPeso = leerEnteroSeguro($("cfg-decimales-peso")?.value, 2, 0, 6);
    const zonaHoraria = String($("cfg-zona-horaria")?.value ?? "America/Bogota").trim() || "America/Bogota";
    const mensajeParaOperariosApp = String($("cfg-mensaje-app")?.value ?? "").trim();
    const urlAyudaExterna = String($("cfg-url-ayuda")?.value ?? "").trim();
    const apiBaseUrlApp = String($("cfg-api-base-url")?.value ?? "").trim();
    const appPreferirFirestoreCache = Boolean(
      /** @type {HTMLInputElement | null} */ ($("cfg-usar-queries-cache"))?.checked
    );

    await setDoc(
      doc(db, COLECCION_CONFIG, DOC_AJUSTES),
      {
        nombreOrganizacion,
        sitioTitulo,
        monedaSimbolo,
        monedaCodigo,
        decimalesMostrarPeso,
        zonaHoraria,
        mensajeParaOperariosApp,
        urlAyudaExterna,
        apiBaseUrlApp,
        appPreferirFirestoreCache,
        actualizadoEn: serverTimestamp(),
      },
      { merge: true }
    );

    await waitForPendingWrites(db);
    await cargarAjustesDesdeServidor();
    logEstado("Ajustes de sitio y app guardados.");
  } catch (e) {
    console.error(e);
    mostrarErrorCfg(e?.message || String(e));
    logEstado("No se pudieron guardar los ajustes.");
  }
}

async function guardarPreciosKg() {
  mostrarErrorCfg("");
  if (!auth.currentUser) {
    mostrarErrorCfg("Inicia sesión para guardar precios.");
    return;
  }

  logEstado("Guardando tarifas de compra…");
  try {
    const preciosPorKg = recogerPreciosPorKgDesdeDom();
    await setDoc(
      doc(db, COLECCION_CONFIG, DOC_AJUSTES),
      { preciosPorKg, actualizadoEn: serverTimestamp() },
      { merge: true }
    );
    await Promise.all(
      Object.entries(preciosPorKg).map(([id, tarifaCompra]) =>
        setDoc(doc(db, COLECCION_CATEGORIAS, id), { tarifaCompra, actualizadoEn: serverTimestamp() }, { merge: true })
      )
    );
    await waitForPendingWrites(db);
    await cargarAjustesDesdeServidor();
    logEstado("Tarifas de compra guardadas.");
  } catch (e) {
    console.error(e);
    mostrarErrorCfg(e?.message || String(e));
    logEstado("No se pudieron guardar los precios.");
  }
}

function actualizarSesionBanner() {
  const u = auth.currentUser;
  const el = $("cfg-sesion-hint");
  if (!el) return;
  if (!u || u.isAnonymous) {
    el.textContent =
      "Sin sesión con permisos: el guardado puede fallar. Inicia sesión en la pantalla de acceso o con el botón de sesión arriba.";
  } else {
    el.textContent = `Sesión: ${String(u.email || u.uid)}`;
  }
}

function init() {
  $("cfg-btn-guardar-sistema")?.addEventListener("click", () => void guardarAjustesSistema());
  $("cfg-btn-guardar-app")?.addEventListener("click", () => void guardarAjustesSistema());
  $("cfg-btn-guardar-precios")?.addEventListener("click", () => void guardarPreciosKg());

  onAuthStateChanged(auth, () => actualizarSesionBanner());
  actualizarSesionBanner();
  void inicializarPaginaConfig();
}

document.addEventListener("DOMContentLoaded", init);
