// nav-activa.js — resalta menú + chrome cabecera/menú + estado sesión (botón power)
import { mountRepdimarPlaneta } from "./repdimar-red.js";
import { auth, onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "./firebase-init.js?v=actualiza2";
import {
  authPortalMarcarSesionPersistida,
  textoEtiquetaSesion,
} from "./auth-shared.js?v=acceso12";
import { initRepdimarAlertasGlobales } from "./alertas-nav.js?v=alerta118";
import { mountRepdimarAyudaFab } from "./repdimar-ayuda-faq.js";
import {
  activarOnline,
  alternarOnlineDesdeMenu,
  estaRepdimarOnline,
  iniciarControlOnline,
  obtenerEstadoOnline,
  ponerOffline,
  REPDIMAR_ONLINE_EVENT,
  REPDIMAR_CIERRE_SESION_EVENT,
} from "./repdimar-online.js?v=actualiza1";
import { collection, db, doc, getDoc, getDocs, getDownloadURL, onSnapshot, query, setDoc, storage, storageRef, where } from "./firebase-init.js?v=actualiza2";
import { abrirCampos, cerrarCampos } from "./repdimar-cifrado.js?v=cifrado1";
import { idOperarioDesdeEmail, leerRolDocumento } from "./auth-shared.js?v=acceso12";
import {
  appDePagina,
  guardarAppsLocal,
  leerAppsLocal,
  normalizarMapaApps,
} from "./aplicaciones-menu.js?v=apps1";

const LS_CHROME_COMPACT = "repdimar-chrome-compact";
const LS_LOGO_ANIM = "repdimar-logo-animacion";
const LS_TEMA = "repdimar-tema";
const ANIMACIONES_LOGO = ["ninguna", "flota", "aura", "orbe", "atomo", "giro", "espera"];

const SVG_FLECHA_ARRIBA = `<svg class="repdimar-toggle-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>`;
const SVG_FLECHA_ABAJO = `<svg class="repdimar-toggle-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
const SVG_POWER = `<svg class="repdimar-toggle-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v10"/><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/></svg>`;
const SVG_ACTUALIZAR = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`;
const SVG_PERSONA = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5.2 19.2c1.3-3.1 3.6-4.6 6.8-4.6s5.5 1.5 6.8 4.6"/></svg>`;

const SVG_ALERTAS = `<svg class="repdimar-toggle-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;

/** @type {HTMLDivElement | null} */
let popoverSesionEl = null;
/** @type {HTMLElement | null} */
let panelUsuarioEl = null;
/** @type {(() => void) | null} */
let unsubDocClickSesion = null;
const LS_INICIO_SESION = "repdimar-sesion-inicio";
let nombreSesionVisible = "";
let horaSesionVisible = "";
let rolUsuarioVisible = "";
let fichaSesionId = "";
/** @type {Record<string, unknown>} */
let fichaSesionData = {};
let fotoSesionUrl = "";
/** @type {(() => void) | null} */
let unsubFichaSesion = null;
/** @type {((ev: MouseEvent) => void) | null} */
let cerrarUsuarioFuera = null;

function nombrePaginaActual() {
  try {
    const p = window.location.pathname || "";
    const base = p.split("/").filter(Boolean).pop() || "index.html";
    return base.toLowerCase();
  } catch {
    return "index.html";
  }
}

function normalizarHref(href) {
  if (!href) return "";
  const h = String(href).trim();
  const sinQuery = h.split("?")[0].split("#")[0];
  const norm = sinQuery.replace(/\\/g, "/").toLowerCase();
  const partes = norm.split("/").filter(Boolean);
  return partes.pop() || norm;
}

function paginaParaResaltar() {
  const actual = nombrePaginaActual();
  if (actual === "configuracion-sistema.html" || actual === "ajustes-globales.html") {
    return "configuracion.html";
  }
  if (
    actual === "recaudos.html" ||
    actual === "control-recaudos.html" ||
    actual === "tarifas.html" ||
    actual === "punto-pago.html"
  ) {
    return "estadisticas.html";
  }
  return actual;
}

function marcarNavActiva() {
  const actual = paginaParaResaltar();
  const links = document.querySelectorAll(".nav-menu a[href]");
  links.forEach((a) => a.classList.remove("nav-activa"));
  for (const a of links) {
    const h = normalizarHref(a.getAttribute("href"));
    if (!h) continue;
    if (h === actual || (actual === "" && h === "index.html")) {
      a.classList.add("nav-activa");
      break;
    }
  }
}

function llevarAOops() {
  const actual = nombrePaginaActual();
  if (!actual || actual === "index.html" || actual === "oops.html") return;
  window.location.replace("oops.html");
}

function aplicarAplicacionesMenu(mapa) {
  const estado = mapa || leerAppsLocal();
  document.querySelectorAll(".nav-menu a[href]").forEach((a) => {
    const app = appDePagina(normalizarHref(a.getAttribute("href")));
    const oculta = Boolean(app && estado[app.id] === false);
    a.classList.toggle("repdimar-app-oculta", oculta);
    if (oculta) a.setAttribute("hidden", "");
    else if (!a.classList.contains("repdimar-pantalla-oculta")) a.removeAttribute("hidden");
  });

  const actual = nombrePaginaActual();
  const appActual = appDePagina(actual);
  const bloqueada = Boolean(appActual && estado[appActual.id] === false);
  document.body.classList.toggle("repdimar-app-bloqueada", bloqueada);
  if (bloqueada) {
    llevarAOops();
    return;
  }
  document.getElementById("repdimar-app-apagada")?.remove();
}

window.repdimarAplicarAplicaciones = aplicarAplicacionesMenu;

async function sincronizarAplicacionesMenu() {
  aplicarAplicacionesMenu(leerAppsLocal());
  try {
    const snap = await getDoc(doc(db, "config_repdimar", "ajustes"));
    if (!snap.exists()) return;
    const remoto = snap.data()?.aplicaciones;
    if (!remoto || typeof remoto !== "object") return;
    const mapa = guardarAppsLocal(normalizarMapaApps(remoto));
    aplicarAplicacionesMenu(mapa);
  } catch (e) {
    console.warn("aplicaciones menu:", e);
  }
}

function cerrarPopoverSesion() {
  if (popoverSesionEl) {
    popoverSesionEl.hidden = true;
    popoverSesionEl.classList.remove("is-open");
  }
  if (unsubDocClickSesion) {
    document.removeEventListener("click", unsubDocClickSesion);
    unsubDocClickSesion = null;
  }
}

function olvidarInicioSesion() {
  try {
    sessionStorage.removeItem(LS_INICIO_SESION);
  } catch {
    /* modo privado */
  }
}

function horaInicioSesion(u) {
  const uid = String(u?.uid || "");
  const meta = u?.metadata?.lastSignInTime ? new Date(u.metadata.lastSignInTime) : new Date();
  const iso = Number.isNaN(meta.getTime()) ? new Date().toISOString() : meta.toISOString();
  try {
    const prev = JSON.parse(sessionStorage.getItem(LS_INICIO_SESION) || "null");
    if (prev && prev.uid === uid && prev.iso) return new Date(prev.iso);
    sessionStorage.setItem(LS_INICIO_SESION, JSON.stringify({ uid, iso }));
  } catch {
    /* sin sessionStorage */
  }
  return new Date(iso);
}

function formatearHoraSesion(fecha) {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) return "—";
  return fecha.toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function nombreDesdeOperador(data, id) {
  const d = data || {};
  const partes = [d.nombre, d.apellido].map((x) => String(x || "").trim()).filter(Boolean);
  if (partes.length) return partes.join(" ");
  const completo = String(d.nombreCompleto || d.NombreCompleto || "").trim();
  if (completo) return completo;
  return String(id || "").trim();
}

async function fichaPorIdFlexible(idPlano) {
  const buscado = String(idPlano || "").trim().toLowerCase();
  if (!buscado) return null;
  const directo = await getDoc(doc(db, "operators", idPlano));
  if (directo.exists() && leerRolDocumento(directo.data() || {})) {
    return { id: directo.id, data: directo.data() || {} };
  }
  let mismos = [];
  try {
    const lista = await getDocs(collection(db, "operators"));
    mismos = lista.docs.filter((item) => item.id.toLowerCase() === buscado);
  } catch (e) {
    console.warn("ficha sesión:", e);
  }
  if (!mismos.length) {
    return directo.exists() ? { id: directo.id, data: directo.data() || {} } : null;
  }
  mismos.sort((a, b) => {
    const peso = (item) => (leerRolDocumento(item.data()) ? 2 : 0) + Math.min(Object.keys(item.data() || {}).length, 20) / 100;
    return peso(b) - peso(a);
  });
  return { id: mismos[0].id, data: mismos[0].data() || {} };
}

async function leerFichaSesion(u) {
  if (!u || u.isAnonymous || !u.email) return null;
  const email = String(u.email);
  const idPlano = idOperarioDesdeEmail(email);
  if (idPlano) {
    const hallado = await fichaPorIdFlexible(idPlano);
    if (hallado) return hallado;
  }
  for (const campo of ["email", "correo"]) {
    try {
      const consulta = query(collection(db, "operators"), where(campo, "==", email));
      const snap = await getDocs(consulta);
      if (!snap.empty) return { id: snap.docs[0].id, data: snap.docs[0].data() || {} };
    } catch {
      /* el campo puede no estar indexado */
    }
  }
  return null;
}

function etiquetaRol(rol) {
  const n = String(rol || "").trim().replace(/_/g, " ");
  if (!n) return "";
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function cerrarPanelUsuario() {
  const panel = panelUsuarioEl?.querySelector("#repdimar-usuario-panel");
  const btn = panelUsuarioEl?.querySelector("#repdimar-usuario-btn");
  if (panel) panel.hidden = true;
  vistaUsuario("menu");
  btn?.setAttribute("aria-expanded", "false");
  if (cerrarUsuarioFuera) {
    document.removeEventListener("click", cerrarUsuarioFuera);
    cerrarUsuarioFuera = null;
  }
}

function abrirPanelUsuario() {
  const panel = panelUsuarioEl?.querySelector("#repdimar-usuario-panel");
  const btn = panelUsuarioEl?.querySelector("#repdimar-usuario-btn");
  if (!panel || panelUsuarioEl?.hidden) return;
  cerrarPopoverSesion();
  panel.hidden = false;
  btn?.setAttribute("aria-expanded", "true");
  cerrarUsuarioFuera = (ev) => {
    const t = /** @type {Node | null} */ (ev.target);
    if (t && panelUsuarioEl?.contains(t)) return;
    cerrarPanelUsuario();
  };
  setTimeout(() => {
    if (cerrarUsuarioFuera) document.addEventListener("click", cerrarUsuarioFuera);
  }, 0);
}

function alternarPanelUsuario() {
  const panel = panelUsuarioEl?.querySelector("#repdimar-usuario-panel");
  if (!panel || panel.hidden) abrirPanelUsuario();
  else cerrarPanelUsuario();
}

async function abrirMiFicha() {
  if (!estaRepdimarOnline()) activarOnline(5);
  let id = fichaSesionId;
  const u = auth.currentUser;
  if (!id && u && !u.isAnonymous) {
    try {
      const ficha = await leerFichaSesion(u);
      id = ficha?.id || "";
      if (id) fichaSesionId = id;
    } catch (e) {
      console.warn("[nav] mi ficha", e);
    }
  }
  if (id) {
    try {
      sessionStorage.setItem("repdimar-usuarios-operario-id", id);
      sessionStorage.setItem("repdimar-usuarios-desde-ficha", "1");
    } catch {
      /* sin sessionStorage */
    }
  }
  cerrarPanelUsuario();
  if (nombrePaginaActual() === "usuarios.html") window.location.reload();
  else window.location.href = "usuarios.html";
}

function leerAnimacionLogo() {
  try {
    const valor = localStorage.getItem(LS_LOGO_ANIM);
    if (ANIMACIONES_LOGO.includes(valor)) return valor;
  } catch {
    /* sin localStorage */
  }
  return "aura";
}

let esperaCuadro = 0;

function detenerEspera() {
  if (esperaCuadro) cancelAnimationFrame(esperaCuadro);
  esperaCuadro = 0;
  document.getElementById("repdimar-logo-espera")?.remove();
}

function iniciarEspera() {
  detenerEspera();
  const origen = document.querySelector('.repdimar-site-chrome header img[src*="logorep"]');
  const bola = document.createElement("img");
  bola.id = "repdimar-logo-espera";
  bola.alt = "";
  bola.src = origen?.getAttribute("src") || "logorep.png";
  document.body.appendChild(bola);
  const ancho = 76;
  const alto = 76;
  let x = Math.min(48, Math.max(0, window.innerWidth - ancho));
  let y = 24;
  let vx = 2.6;
  let vy = 2.1;
  const mover = () => {
    if (!document.querySelector(".repdimar-logo-anim-espera")) {
      detenerEspera();
      return;
    }
    const maxX = Math.max(0, window.innerWidth - ancho);
    const maxY = Math.max(0, window.innerHeight - alto);
    x += vx;
    y += vy;
    if (x <= 0 || x >= maxX) {
      vx *= -1;
      x = Math.max(0, Math.min(maxX, x));
    }
    if (y <= 0 || y >= maxY) {
      vy *= -1;
      y = Math.max(0, Math.min(maxY, y));
    }
    bola.style.left = `${x}px`;
    bola.style.top = `${y}px`;
    esperaCuadro = requestAnimationFrame(mover);
  };
  esperaCuadro = requestAnimationFrame(mover);
}

function aplicarAnimacionLogo(valor) {
  const anim = ANIMACIONES_LOGO.includes(valor) ? valor : "aura";
  document.querySelectorAll(".repdimar-site-chrome header a").forEach((enlace) => {
    if (!(enlace instanceof HTMLAnchorElement) || !enlace.querySelector('img[src*="logorep"]')) return;
    if (enlace.querySelector(".repdimar-atomo")) return;
    const atomo = document.createElement("span");
    atomo.className = "repdimar-atomo";
    atomo.setAttribute("aria-hidden", "true");
    atomo.innerHTML =
      '<span class="repdimar-orbita"><i></i></span><span class="repdimar-orbita repdimar-orbita-2"><i></i></span><span class="repdimar-orbita repdimar-orbita-3"><i></i></span>';
    enlace.appendChild(atomo);
  });
  document.querySelectorAll(".repdimar-site-chrome").forEach((chrome) => {
    for (const nombre of ANIMACIONES_LOGO) chrome.classList.remove(`repdimar-logo-anim-${nombre}`);
    if (anim !== "ninguna") chrome.classList.add(`repdimar-logo-anim-${anim}`);
  });
  document.querySelectorAll("[data-logo-anim]").forEach((btn) => {
    const on = btn.getAttribute("data-logo-anim") === anim;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
  if (anim === "espera") iniciarEspera();
  else detenerEspera();
}

function vistaUsuario(vista) {
  const menu = panelUsuarioEl?.querySelector(".repdimar-usuario-menu");
  const opciones = panelUsuarioEl?.querySelector("#repdimar-personalizar-lista");
  const logo = panelUsuarioEl?.querySelector("#repdimar-logo-lista");
  const clave = panelUsuarioEl?.querySelector("#repdimar-clave");
  const tema = panelUsuarioEl?.querySelector("#repdimar-tema");
  const titulo = panelUsuarioEl?.querySelector("#repdimar-usuario-seccion");
  if (menu) menu.hidden = vista !== "menu";
  if (opciones) opciones.hidden = vista !== "personalizar";
  if (logo) logo.hidden = vista !== "logo";
  if (clave) clave.hidden = vista !== "clave";
  if (tema) tema.hidden = vista !== "tema";
  if (titulo) {
    const nombres = {
      logo: "Logo",
      personalizar: "Personalizar web",
      clave: "Contraseña",
      tema: "Apariencia",
    };
    titulo.textContent = nombres[vista] || "Opciones";
  }
}

function urlImagenVisible(valor) {
  if (valor && typeof valor === "object") {
    for (const clave of ["url", "downloadURL", "src", "href", "uri"]) {
      const hallada = urlImagenVisible(valor[clave]);
      if (hallada) return hallada;
    }
    return "";
  }
  const texto = String(valor ?? "").trim();
  if (/^data:image\//i.test(texto)) return texto.replace(/\s+/g, "");
  if (/^(https?:|blob:)/i.test(texto)) return texto;
  return "";
}

function urlFotoDe(data) {
  const d = data || {};
  const planos = [d, d.perfil, d.usuario, d.profile, d.datos, d.operario, d.operator].filter(
    (x) => x && typeof x === "object"
  );
  for (const obj of planos) {
    for (const clave of Object.keys(obj)) {
      const normal = clave
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[_\s-]/g, "")
        .toLowerCase();
      if (!/foto|photo|avatar|imagen/.test(normal)) continue;
      const visible = urlImagenVisible(obj[clave]);
      if (visible) return visible;
    }
  }
  return urlImagenVisible(auth.currentUser?.photoURL);
}

let fotoTicket = 0;

async function completarFotoSesion(data, id) {
  const ticket = ++fotoTicket;
  const directa = urlFotoDe(data);
  if (directa) {
    fotoSesionUrl = directa;
    if (ticket === fotoTicket) pintarTextosUsuario();
    return;
  }
  if (!id) return;
  try {
    const url = await getDownloadURL(storageRef(storage, `operators/${id}/perfil.jpg`));
    if (ticket !== fotoTicket) return;
    fotoSesionUrl = url;
    pintarTextosUsuario();
  } catch {
    /* el perfil no tiene archivo en Storage */
  }
}

function aplicarTema(tema) {
  const claro = tema === "claro";
  document.documentElement.classList.toggle("repdimar-tema-claro", claro);
  try {
    localStorage.setItem(LS_TEMA, claro ? "claro" : "oscuro");
  } catch {
    /* modo privado */
  }
  panelUsuarioEl?.querySelectorAll("[data-tema]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.getAttribute("data-tema") === (claro ? "claro" : "oscuro"));
  });
}

function claveParaFirebase(clave) {
  const c = String(clave || "");
  if (c.length >= 6) return c;
  return (c + "000000").slice(0, 6);
}

function campoContrasena(data) {
  const claves = Object.keys(data || {});
  const normal = (valor) =>
    String(valor || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  for (const preferida of ["contraseña", "contrasena", "password"]) {
    const hallada = claves.find((clave) => normal(clave) === normal(preferida));
    if (hallada) return hallada;
  }
  return "contraseña";
}

async function guardarContrasenaUsuario(evento) {
  evento.preventDefault();
  evento.stopPropagation();
  const estado = panelUsuarioEl?.querySelector("#repdimar-clave-estado");
  const actual = String(panelUsuarioEl?.querySelector("#repdimar-clave-actual")?.value || "");
  const nueva = String(panelUsuarioEl?.querySelector("#repdimar-clave-nueva")?.value || "");
  const repetir = String(panelUsuarioEl?.querySelector("#repdimar-clave-repetir")?.value || "");
  const decir = (texto) => {
    if (estado) estado.textContent = texto;
  };
  if (!nueva || nueva !== repetir) {
    decir("La contraseña nueva y la confirmación tienen que coincidir.");
    return;
  }
  if (!estaRepdimarOnline()) {
    decir("Pasa a Online para guardar la contraseña.");
    return;
  }
  const u = auth.currentUser;
  if (!u || u.isAnonymous || !fichaSesionId) {
    decir("No hay una ficha de operario para actualizar.");
    return;
  }
  try {
    const tieneClave = (u.providerData || []).some((p) => p.providerId === "password");
    if (tieneClave) {
      if (!actual) {
        decir("Escribe la contraseña actual.");
        return;
      }
      let entro = false;
      let ultimo = null;
      for (const candidata of [...new Set([actual, claveParaFirebase(actual)])]) {
        try {
          await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email || "", candidata));
          entro = true;
          break;
        } catch (e) {
          ultimo = e;
        }
      }
      if (!entro) throw ultimo || new Error("La contraseña actual no coincide.");
      await updatePassword(u, claveParaFirebase(nueva));
    }
    const plano = await abrirCampos(fichaSesionData || {});
    const campo = campoContrasena(plano);
    await setDoc(doc(db, "operators", fichaSesionId), await cerrarCampos({ [campo]: nueva }), { merge: true });
    fichaSesionData = { ...plano, [campo]: nueva };
    panelUsuarioEl?.querySelector("#repdimar-clave")?.reset();
    decir("Contraseña actualizada en la base de datos.");
  } catch (e) {
    decir(e?.message || "No se pudo actualizar la contraseña.");
  }
}

function asegurarPanelUsuario() {
  if (panelUsuarioEl) return panelUsuarioEl;
  const el = document.createElement("div");
  el.id = "repdimar-usuario-root";
  el.hidden = true;
  el.innerHTML = `
    <button type="button" id="repdimar-usuario-btn" aria-label="Usuario" aria-haspopup="dialog" aria-expanded="false" title="Usuario">${SVG_PERSONA}</button>
    <div id="repdimar-usuario-panel" class="repdimar-usuario-panel" hidden role="dialog" aria-label="Opciones del usuario">
      <header class="repdimar-usuario-head">
        <a id="repdimar-usuario-inicio" class="repdimar-usuario-foto-link" href="index.html" title="Inicio">
          <img id="repdimar-usuario-foto" alt="" hidden />
          <span>Inicio</span>
        </a>
        <div>
          <p class="repdimar-usuario-kicker">Sesión</p>
          <strong id="repdimar-usuario-nombre"></strong>
          <p id="repdimar-usuario-rol"></p>
          <p id="repdimar-usuario-hora"></p>
        </div>
      </header>
      <p class="repdimar-usuario-kicker" id="repdimar-usuario-seccion">Opciones</p>
      <nav class="repdimar-usuario-menu" aria-label="Opciones del usuario actual">
        <a href="usuarios.html" id="repdimar-usuario-ficha">Mi ficha</a>
        <button type="button" data-vista="clave">Contraseña</button>
        <button type="button" data-vista="tema">Apariencia</button>
        <button type="button" id="repdimar-personalizar">Personalizar web</button>
        <a href="configuracion.html">Configuración</a>
        <a href="ayuda.html">Ayuda</a>
        <button type="button" id="repdimar-usuario-salir">Cerrar sesión</button>
      </nav>
      <form id="repdimar-clave" class="repdimar-usuario-form" hidden>
        <label>Contraseña actual<input id="repdimar-clave-actual" type="password" autocomplete="current-password" /></label>
        <label>Nueva<input id="repdimar-clave-nueva" type="password" autocomplete="new-password" /></label>
        <label>Confirmar<input id="repdimar-clave-repetir" type="password" autocomplete="new-password" /></label>
        <p id="repdimar-clave-estado"></p>
        <div class="repdimar-usuario-form-acciones">
          <button type="submit">Guardar</button>
          <button type="button" data-vista="menu">Volver</button>
        </div>
      </form>
      <nav id="repdimar-tema" class="repdimar-usuario-menu" hidden aria-label="Apariencia">
        <button type="button" data-vista="menu">Volver</button>
        <button type="button" data-tema="oscuro">Oscuro</button>
        <button type="button" data-tema="claro">Claro</button>
      </nav>
      <nav id="repdimar-personalizar-lista" class="repdimar-usuario-menu" hidden aria-label="Personalizar web">
        <button type="button" data-vista="menu">Volver</button>
        <button type="button" data-vista="logo">Logo</button>
      </nav>
      <nav id="repdimar-logo-lista" class="repdimar-usuario-menu" hidden aria-label="Animación del logo">
        <button type="button" data-vista="personalizar">Volver</button>
        <button type="button" data-logo-anim="ninguna" aria-pressed="false">Sin animación</button>
        <button type="button" data-logo-anim="flota" aria-pressed="false">Flote</button>
        <button type="button" data-logo-anim="aura" aria-pressed="false">Aura</button>
        <button type="button" data-logo-anim="orbe" aria-pressed="false">Orbe</button>
        <button type="button" data-logo-anim="atomo" aria-pressed="false">Átomo</button>
        <button type="button" data-logo-anim="giro" aria-pressed="false">Giro 3D</button>
        <button type="button" data-logo-anim="espera" aria-pressed="false">Pantalla de espera</button>
      </nav>
    </div>`;
  document.body.appendChild(el);
  el.querySelector("#repdimar-usuario-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    alternarPanelUsuario();
  });
  el.querySelector("#repdimar-usuario-ficha")?.addEventListener("click", (ev) => {
    ev.preventDefault();
    void abrirMiFicha();
  });
  el.querySelector("#repdimar-usuario-salir")?.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    try {
      olvidarInicioSesion();
      authPortalMarcarSesionPersistida(false);
      cerrarPanelUsuario();
      await signOut(auth);
    } catch (e) {
      console.error(e);
    }
  });
  el.querySelector("#repdimar-usuario-panel")?.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target : null;
    const vista = t?.closest("[data-vista]")?.getAttribute("data-vista") || "";
    if (vista === "menu" || vista === "personalizar" || vista === "logo" || vista === "clave" || vista === "tema") {
      ev.stopPropagation();
      vistaUsuario(vista);
      return;
    }
    const tema = t?.closest("[data-tema]")?.getAttribute("data-tema") || "";
    if (tema === "claro" || tema === "oscuro") {
      ev.stopPropagation();
      aplicarTema(tema);
      return;
    }
    const anim = t?.closest("[data-logo-anim]")?.getAttribute("data-logo-anim") || "";
    if (!ANIMACIONES_LOGO.includes(anim)) return;
    ev.stopPropagation();
    try {
      localStorage.setItem(LS_LOGO_ANIM, anim);
    } catch {
      /* sin localStorage */
    }
    aplicarAnimacionLogo(anim);
  });
  el.querySelector("#repdimar-personalizar")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    vistaUsuario("personalizar");
  });
  el.querySelector("#repdimar-clave")?.addEventListener("submit", (ev) => {
    void guardarContrasenaUsuario(ev);
  });
  aplicarAnimacionLogo(leerAnimacionLogo());
  try {
    aplicarTema(localStorage.getItem(LS_TEMA) === "claro" ? "claro" : "oscuro");
  } catch {
    aplicarTema("oscuro");
  }
  panelUsuarioEl = el;
  return el;
}

function dejarDeVigilarFicha() {
  if (unsubFichaSesion) {
    unsubFichaSesion();
    unsubFichaSesion = null;
  }
}

function aplicarRolDeFicha(data, id) {
  const rol = leerRolDoc(data);
  rolSesion = rol;
  rolUsuarioVisible = etiquetaRol(rol);
  fichaSesionData = data || {};
  fotoSesionUrl = urlFotoDe(data);
  void completarFotoSesion(data, id);
  const nombre = nombreDesdeOperador(data, id);
  if (nombre) nombreSesionVisible = nombre;
  pintarTextosUsuario();
  actualizarContenidoPopoverSesion();
  if (pantallasAcceso.size) aplicarVisibilidadPantallas();
}

function vigilarFichaSesion(id) {
  dejarDeVigilarFicha();
  if (!id) return;
  unsubFichaSesion = onSnapshot(
    doc(db, "operators", id),
    (snap) => {
      if (!snap.exists() || auth.currentUser?.isAnonymous) return;
      aplicarRolDeFicha(snap.data() || {}, snap.id);
    },
    (e) => console.warn("ficha sesión:", e)
  );
}

window.addEventListener("repdimar-operador-rol", (ev) => {
  const id = String(ev.detail?.id || "");
  const rol = String(ev.detail?.rol || "");
  if (!id || !fichaSesionId || fichaSesionId.toLowerCase() !== id.toLowerCase()) return;
  aplicarRolDeFicha({ ...fichaSesionData, rol }, fichaSesionId);
});

function pintarTextosUsuario() {
  const nombreEl = panelUsuarioEl?.querySelector("#repdimar-usuario-nombre");
  const rolEl = panelUsuarioEl?.querySelector("#repdimar-usuario-rol");
  const horaEl = panelUsuarioEl?.querySelector("#repdimar-usuario-hora");
  const foto = panelUsuarioEl?.querySelector("#repdimar-usuario-foto");
  const btn = panelUsuarioEl?.querySelector("#repdimar-usuario-btn");
  if (nombreEl) nombreEl.textContent = nombreSesionVisible;
  if (rolEl) rolEl.textContent = rolUsuarioVisible ? `Perfil · ${rolUsuarioVisible}` : "";
  if (horaEl) horaEl.textContent = horaSesionVisible ? `Inicio · ${horaSesionVisible}` : "";
  const pintarImagen = (img) => {
    img.referrerPolicy = "no-referrer";
    img.alt = "Foto de perfil";
    img.onerror = () => {
      img.onerror = null;
      if (!fichaSesionId) return;
      getDownloadURL(storageRef(storage, `operators/${fichaSesionId}/perfil.jpg`))
        .then((url) => {
          if (url && url !== img.src) img.src = url;
        })
        .catch(() => {});
    };
    img.src = fotoSesionUrl;
  };
  if (foto instanceof HTMLImageElement) {
    foto.hidden = !fotoSesionUrl;
    if (fotoSesionUrl) pintarImagen(foto);
  }
  if (btn) {
    btn.replaceChildren();
    if (fotoSesionUrl) {
      const img = document.createElement("img");
      pintarImagen(img);
      btn.appendChild(img);
    } else {
      btn.innerHTML = SVG_PERSONA;
    }
  }
}

async function pintarPanelUsuario() {
  const el = asegurarPanelUsuario();
  const u = auth.currentUser;
  const ok = Boolean(u && !u.isAnonymous);
  if (!ok) {
    nombreSesionVisible = "";
    horaSesionVisible = "";
    rolUsuarioVisible = "";
    fichaSesionId = "";
    fichaSesionData = {};
    fotoSesionUrl = "";
    fotoTicket += 1;
    dejarDeVigilarFicha();
    cerrarPanelUsuario();
    el.hidden = true;
    return;
  }
  nombreSesionVisible = textoEtiquetaSesion(u);
  horaSesionVisible = formatearHoraSesion(horaInicioSesion(u));
  el.hidden = false;
  pintarTextosUsuario();
  try {
    const ficha = await leerFichaSesion(u);
    if (auth.currentUser?.uid !== u.uid) return;
    fichaSesionId = ficha?.id || "";
    const nombre = ficha ? nombreDesdeOperador(ficha.data, ficha.id) : "";
    if (nombre) nombreSesionVisible = nombre;
    if (ficha) aplicarRolDeFicha(ficha.data, ficha.id);
    else {
      rolUsuarioVisible = "";
      pintarTextosUsuario();
    }
    vigilarFichaSesion(fichaSesionId);
  } catch (e) {
    console.warn("panel usuario:", e);
  }
}

function actualizarContenidoPopoverSesion() {
  if (!popoverSesionEl) return;
  const estado = popoverSesionEl.querySelector("#repdimar-sesion-estado");
  const btnOut = /** @type {HTMLButtonElement | null} */ (
    popoverSesionEl.querySelector("#repdimar-sesion-signout")
  );
  const u = auth.currentUser;
  const ok = Boolean(u && !u.isAnonymous);

  if (estado) {
    if (!ok) {
      estado.innerHTML =
        "<strong>Sin sesión</strong><br /><span class=\"repdimar-sesion-detalle\">Inicia sesión en la pantalla de acceso.</span>";
    } else {
      const linea = nombreSesionVisible || textoEtiquetaSesion(u);
      const hora = horaSesionVisible || formatearHoraSesion(horaInicioSesion(u));
      const rolLinea = rolUsuarioVisible
        ? `<br /><span class="repdimar-sesion-detalle">Perfil · ${escapeHtml(rolUsuarioVisible)}</span>`
        : "";
      estado.innerHTML = `<strong>${escapeHtml(linea)}</strong><br /><span class="repdimar-sesion-detalle">Inicio · ${escapeHtml(
        hora
      )}</span>${rolLinea}`;
    }
  }
  if (btnOut) {
    btnOut.hidden = !ok;
    btnOut.disabled = !ok;
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function ensurePopoverSesion() {
  if (popoverSesionEl) return popoverSesionEl;

  const el = document.createElement("div");
  el.id = "repdimar-sesion-popover";
  el.className = "repdimar-sesion-popover";
  el.hidden = true;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Estado de la sesión");
  el.innerHTML = `
    <div class="repdimar-sesion-popover-inner">
      <p id="repdimar-sesion-estado" class="repdimar-sesion-estado"></p>
      <button type="button" id="repdimar-sesion-cabecera" class="repdimar-sesion-cabecera">${SVG_FLECHA_ARRIBA}<span>Ocultar cabecera</span></button>
      <button type="button" id="repdimar-sesion-signout" class="repdimar-sesion-signout">Cerrar sesión</button>
    </div>`;
  document.body.appendChild(el);

  el.querySelector("#repdimar-sesion-signout")?.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    try {
      olvidarInicioSesion();
      authPortalMarcarSesionPersistida(false);
      await signOut(auth);
      cerrarPopoverSesion();
    } catch (e) {
      console.error(e);
    }
  });

  popoverSesionEl = el;
  actualizarContenidoPopoverSesion();
  return el;
}

function posicionarPopover(anchor) {
  const pop = ensurePopoverSesion();
  const rect = anchor.getBoundingClientRect();
  const w = 260;
  let left = rect.right - w;
  if (left < 8) left = 8;
  if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
  let top = rect.bottom + 6;
  pop.style.width = `${w}px`;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  const ph = pop.offsetHeight || 160;
  if (top + ph > window.innerHeight - 8) {
    top = Math.max(8, rect.top - ph - 6);
    pop.style.top = `${top}px`;
  }
}

function togglePopoverSesion(anchorBtn) {
  const pop = ensurePopoverSesion();
  actualizarContenidoPopoverSesion();

  if (popoverSesionEl && !popoverSesionEl.hidden && popoverSesionEl.classList.contains("is-open")) {
    cerrarPopoverSesion();
    return;
  }

  pop.hidden = false;
  pop.classList.add("is-open");
  posicionarPopover(anchorBtn);

  unsubDocClickSesion = (ev) => {
    const t = /** @type {Node | null} */ (ev.target);
    if (!t) return;
    if (popoverSesionEl?.contains(t)) return;
    if (anchorBtn.contains(t)) return;
    cerrarPopoverSesion();
  };
  setTimeout(() => document.addEventListener("click", unsubDocClickSesion), 0);
}

/** Envuelve cabecera + menú, flecha compacto + botón sesión. */
function envolverChromeSitio() {
  const nav = document.querySelector("nav.nav-menu");
  if (!nav || nav.closest(".repdimar-site-chrome")) return;

  const prev = nav.previousElementSibling;
  const chrome = document.createElement("div");
  chrome.className = "repdimar-site-chrome";
  ensurePopoverSesion();

  const btn = document.getElementById("repdimar-sesion-cabecera");

  const btnAlertas = document.createElement("button");
  btnAlertas.type = "button";
  btnAlertas.id = "repdimar-nav-alertas-btn";
  btnAlertas.className = "repdimar-head-toggle repdimar-nav-alertas-btn";
  btnAlertas.setAttribute("aria-label", "Alertas");
  btnAlertas.setAttribute("aria-controls", "usuarios-alertas-popover");
  btnAlertas.setAttribute("aria-expanded", "false");
  btnAlertas.title = "Alertas";

  btnAlertas.innerHTML = SVG_ALERTAS;

  const badgeAlertasNav = document.createElement("span");
  badgeAlertasNav.id = "repdimar-nav-alertas-badge";
  badgeAlertasNav.className = "repdimar-nav-alertas-badge";
  badgeAlertasNav.hidden = true;
  badgeAlertasNav.textContent = "0";
  badgeAlertasNav.setAttribute("aria-hidden", "true");
  btnAlertas.appendChild(badgeAlertasNav);

  const btnPower = document.createElement("button");
  btnPower.type = "button";
  btnPower.className = "repdimar-head-toggle repdimar-auth-power-btn";
  btnPower.setAttribute("aria-label", "Estado de la sesión");
  btnPower.setAttribute("aria-haspopup", "dialog");
  btnPower.title = "Ver sesión / cerrar sesión";
  btnPower.innerHTML = SVG_POWER;

  const parent = nav.parentNode;
  if (!parent) return;

  const anchor = prev && prev.tagName === "HEADER" ? prev : nav;
  parent.insertBefore(chrome, anchor);

  if (prev && prev.tagName === "HEADER") {
    chrome.appendChild(prev);
  }
  chrome.appendChild(nav);

  // Paisaje del header → fondo grande del chrome; el menú queda dentro de la imagen
  chrome.classList.add("repdimar-chrome-hero");
  aplicarAnimacionLogo(leerAnimacionLogo());
  const tablaFondo = chrome.querySelector("header table");
  if (tablaFondo) {
    let bgImg = "";
    const attr = tablaFondo.getAttribute("style") || "";
    const m = attr.match(/background-image\s*:\s*url\(\s*(['"]?)([^'")]+)\1\s*\)/i);
    if (m && m[2]) {
      bgImg = `url("${m[2].trim()}")`;
    } else if (tablaFondo.style.backgroundImage && tablaFondo.style.backgroundImage !== "none") {
      bgImg = tablaFondo.style.backgroundImage;
    } else {
      const computed = window.getComputedStyle(tablaFondo).backgroundImage;
      if (computed && computed !== "none") bgImg = computed;
    }
    if (bgImg) {
      chrome.style.setProperty("--repdimar-hero-bg", bgImg);
      chrome.style.backgroundImage = bgImg;
      tablaFondo.style.setProperty("background-image", "none", "important");
    }
  }

  const bannerOffline = document.createElement("p");
  bannerOffline.className = "repdimar-online-banner";
  bannerOffline.id = "repdimar-online-banner";
  bannerOffline.textContent =
    "Modo Offline: datos congelados. Puede consultar la vista previa de la última Online; al reconectar se actualizará. Pulse Online e indique los minutos.";
  chrome.appendChild(bannerOffline);
  asegurarPanelUsuario();
  void pintarPanelUsuario();

  const enlaces = nav.querySelectorAll("a[href]");
  let ayudaLink = null;
  for (const a of enlaces) {
    const h = normalizarHref(a.getAttribute("href") || "");
    const archivo = h.split("/").pop() || "";
    if (archivo === "ayuda.html") {
      ayudaLink = a;
      break;
    }
  }

  const btnOnline = document.createElement("button");
  btnOnline.type = "button";
  btnOnline.id = "repdimar-nav-online-btn";
  btnOnline.className = "repdimar-online-btn is-offline";
  btnOnline.setAttribute("aria-pressed", "false");
  btnOnline.title = "Modo Offline: datos congelados. Pulse para pasar a Online.";
  btnOnline.innerHTML =
    '<span class="repdimar-online-dot" aria-hidden="true"></span><span class="repdimar-online-label">Offline</span><span class="repdimar-online-mins" hidden></span>';

  const btnActualizar = document.createElement("button");
  btnActualizar.type = "button";
  btnActualizar.id = "repdimar-nav-actualizar-btn";
  btnActualizar.className = "repdimar-online-btn repdimar-actualizar-btn";
  btnActualizar.title = "Actualizar los datos de esta ventana y volver a desconectar";
  btnActualizar.setAttribute("aria-label", "Actualizar");
  btnActualizar.innerHTML = SVG_ACTUALIZAR;

  btnActualizar.addEventListener("click", (e) => {
    e.stopPropagation();
    if (btnActualizar.disabled) return;
    cerrarPopoverSesion();
    cerrarPanelUsuario();
    btnActualizar.disabled = true;
    btnActualizar.classList.add("is-busy");
    try {
      sessionStorage.setItem("repdimar-refresco-desconectar", "1");
      sessionStorage.setItem("repdimar-refresco-inicio", String(Date.now()));
    } catch {
      /* sin sessionStorage */
    }
    try {
      if (!estaRepdimarOnline()) activarOnline(3, { silencioso: true });
    } catch (err) {
      console.warn("actualizar:", err);
    }
    window.location.reload();
  });

  function pintarBotonOnline() {
    const st = obtenerEstadoOnline();
    const label = btnOnline.querySelector(".repdimar-online-label");
    const mins = btnOnline.querySelector(".repdimar-online-mins");
    const restRefresco = msRefrescoRestantes();
    btnOnline.classList.toggle("is-online", st.online);
    btnOnline.classList.toggle("is-offline", !st.online);
    btnOnline.setAttribute("aria-pressed", st.online ? "true" : "false");
    if (restRefresco > 0) {
      if (label) label.textContent = st.online ? "Online" : "Offline";
      if (mins) {
        mins.hidden = false;
        mins.textContent = textoDuracionExacta(restRefresco);
      }
      btnOnline.title = `Actualizando · quedan ${textoDuracionExacta(restRefresco)}`;
      return;
    }
    if (label) label.textContent = st.online ? "Online" : "Offline";
    if (mins) {
      if (st.online && st.restantesMs > 0) {
        mins.hidden = false;
        mins.textContent = textoDuracionExacta(st.restantesMs);
        btnOnline.title = `Online · quedan ${mins.textContent}. Pulse para pasar a Offline.`;
      } else {
        mins.hidden = true;
        mins.textContent = "";
        btnOnline.title = "Modo Offline: datos congelados. Pulse para pasar a Online.";
      }
    }
  }

  btnOnline.addEventListener("click", (e) => {
    e.stopPropagation();
    cerrarPopoverSesion();
    cerrarPanelUsuario();
    alternarOnlineDesdeMenu();
    pintarBotonOnline();
  });

  let relojOnline = 0;
  function asegurarRelojOnline() {
    if (relojOnline) return;
    const paso = () => {
      const st = obtenerEstadoOnline();
      const sigue = msRefrescoRestantes() > 0 || (st.online && st.restantesMs > 0);
      pintarBotonOnline();
      if (!sigue) {
        relojOnline = 0;
        return;
      }
      relojOnline = window.setTimeout(paso, 50);
    };
    paso();
  }

  window.addEventListener(REPDIMAR_ONLINE_EVENT, () => asegurarRelojOnline());
  asegurarRelojOnline();

  const acciones = document.createElement("span");
  acciones.className = "repdimar-nav-toggle-grupo";
  acciones.appendChild(btnOnline);
  acciones.appendChild(btnActualizar);
  acciones.appendChild(btnAlertas);
  acciones.appendChild(btnPower);

  pintarBotonOnline();

  if (ayudaLink && ayudaLink.parentNode === nav) {
    const grupo = document.createElement("span");
    grupo.className = "repdimar-nav-ayuda-grupo";
    ayudaLink.parentNode.insertBefore(grupo, ayudaLink);
    grupo.appendChild(ayudaLink);
    grupo.appendChild(acciones);
  } else {
    nav.appendChild(acciones);
  }

  function aplicarIconoCompacto(compact) {
    if (!btn) return;
    btn.innerHTML = `${compact ? SVG_FLECHA_ABAJO : SVG_FLECHA_ARRIBA}<span>${compact ? "Mostrar cabecera" : "Ocultar cabecera"}</span>`;
    btn.setAttribute("aria-expanded", compact ? "false" : "true");
    btn.setAttribute("aria-label", compact ? "Mostrar cabecera" : "Ocultar cabecera");
    btn.title = compact ? "Mostrar cabecera completa" : "Ocultar cabecera (solo menú pegado arriba)";
    asegurarPanelUsuario().classList.toggle("is-cabecera-oculta", compact);
  }

  try {
    if (localStorage.getItem(LS_CHROME_COMPACT) === "1") {
      chrome.classList.add("repdimar-chrome-compact");
      aplicarIconoCompacto(true);
    }
  } catch {
    /* sin localStorage */
  }

  btnAlertas.addEventListener("click", (e) => {
    e.stopPropagation();
    cerrarPopoverSesion();
    cerrarPanelUsuario();
    if (typeof window.repdimarToggleAlertasPanel === "function") {
      window.repdimarToggleAlertasPanel();
    }
  });

  btn?.addEventListener("click", (e) => {
    e.stopPropagation();
    chrome.classList.toggle("repdimar-chrome-compact");
    const compact = chrome.classList.contains("repdimar-chrome-compact");
    aplicarIconoCompacto(compact);
    try {
      localStorage.setItem(LS_CHROME_COMPACT, compact ? "1" : "0");
    } catch {
      /* ignorar */
    }
    cerrarPopoverSesion();
  });

  btnPower.addEventListener("click", (e) => {
    e.stopPropagation();
    cerrarPanelUsuario();
    togglePopoverSesion(btnPower);
  });

  onAuthStateChanged(auth, () => {
    void pintarPanelUsuario().finally(() => actualizarContenidoPopoverSesion());
    void aplicarAccesoPantallas();
  });

  window.addEventListener("resize", () => {
    if (popoverSesionEl && !popoverSesionEl.hidden && popoverSesionEl.classList.contains("is-open")) {
      posicionarPopover(btnPower);
    }
  });
}

window.addEventListener("repdimar-auth-changed", (e) => {
  const evt = /** @type {CustomEvent<{ user?: unknown }>} */ (e);
  if (evt.detail?.user) return;
  cerrarPanelUsuario();
  cerrarPopoverSesion();
});

window.addEventListener(REPDIMAR_CIERRE_SESION_EVENT, async () => {
  try {
    olvidarInicioSesion();
    authPortalMarcarSesionPersistida(false);
    await signOut(auth);
  } catch (e) {
    console.error("Cierre de sesión por Offline:", e);
  }
  try {
    window.location.reload();
  } catch {
    /* noop */
  }
});

const PAGINA_A_PANTALLA = {
  "index.html": "inicio",
  "recoleccion.html": "recoleccion",
  "clasificacion.html": "clasificacion",
  "historial.html": "historial",
  "ingresos.html": "ingresos",
  "bodega.html": "bodega",
  "pesaje.html": "pesaje",
  "transporte.html": "transporte",
  "procesamiento.html": "procesamiento",
  "usuarios.html": "operadores",
  "operadores.html": "operadores",
  "estadisticas.html": "estadisticas",
  "recaudos.html": "estadisticas_recaudos",
  "control-recaudos.html": "estadisticas_recaudos",
  "tarifas.html": "estadisticas_tarifas",
  "punto-pago.html": "punto_pago",
  "nfc.html": "nfc",
  "tarjetas.html": "tarjetas",
  "configuracion.html": "configuracion",
  "configuracion-sistema.html": "configuracion",
  "ajustes-globales.html": "pantallas",
  "ayuda.html": "ayuda",
};

/** @type {Map<string, { visible: boolean, roles: string[] | null }>} */
let pantallasAcceso = new Map();
let rolSesion = "";
let escuchandoPantallas = false;
const LS_MENU_ACCESO = "repdimar-menu-acceso";
const LS_MENU_OCULTOS = "repdimar-menu-ocultos";

function archivosOcultos() {
  const ocultos = [];
  for (const [archivo, id] of Object.entries(PAGINA_A_PANTALLA)) {
    if (!pantallaPermitida(pantallasAcceso.get(id))) ocultos.push(archivo);
  }
  return ocultos;
}

function guardarMenuAccesoLocal() {
  try {
    const pantallas = {};
    pantallasAcceso.forEach((valor, id) => {
      pantallas[id] = valor;
    });
    const paquete = JSON.stringify({ rol: rolSesion, pantallas });
    localStorage.setItem(LS_MENU_ACCESO, paquete);
    localStorage.setItem(LS_MENU_OCULTOS, JSON.stringify(archivosOcultos()));
  } catch {
    /* modo privado */
  }
}

function hayMenuGuardado() {
  try {
    return Boolean(localStorage.getItem(LS_MENU_OCULTOS) || localStorage.getItem(LS_MENU_ACCESO));
  } catch {
    return false;
  }
}

function soltarMenuCompleto() {
  if (hayMenuGuardado()) return;
  document.documentElement.classList.add("repdimar-menu-listo");
  document.getElementById("repdimar-menu-previo")?.remove();
}

function leerMenuAccesoGuardado() {
  try {
    return JSON.parse(localStorage.getItem(LS_MENU_ACCESO) || sessionStorage.getItem(LS_MENU_ACCESO) || "null");
  } catch {
    return null;
  }
}

function aplicarMenuAccesoLocal() {
  try {
    const raw = leerMenuAccesoGuardado();
    if (!raw || !raw.pantallas || typeof raw.pantallas !== "object") return false;
    rolSesion = String(raw.rol || "");
    pantallasAcceso = new Map(Object.entries(raw.pantallas));
    if (!pantallasAcceso.size) return false;
    aplicarVisibilidadPantallas();
    return true;
  } catch {
    return false;
  }
}

function mapaPantallas(snap) {
  const mapa = new Map();
  snap.forEach((item) => {
    const d = item.data() || {};
    mapa.set(item.id, {
      visible: d.visible !== false,
      roles: Array.isArray(d.roles) ? d.roles.map((x) => String(x)) : null,
    });
  });
  return mapa;
}

function publicarPantallas(mapa) {
  pantallasAcceso = mapa;
  const u = auth.currentUser;
  if (u && !u.isAnonymous && !rolSesion) return;
  guardarMenuAccesoLocal();
  aplicarVisibilidadPantallas();
}

function escucharPantallas() {
  if (escuchandoPantallas || !estaRepdimarOnline()) return;
  escuchandoPantallas = true;
  onSnapshot(
    collection(db, "pantallas"),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.size) return;
      publicarPantallas(mapaPantallas(snap));
    },
    (e) => console.warn("pantallas por rol:", e)
  );
}

function normRol(valor) {
  return String(valor || "").trim().toLowerCase();
}

function leerRolDoc(data) {
  return normRol(leerRolDocumento(data));
}

async function leerRolSesion() {
  const u = auth.currentUser;
  if (!u || u.isAnonymous || !u.email) return "";
  const ficha = await leerFichaSesion(u);
  return ficha ? leerRolDoc(ficha.data) : "";
}

function enlaceDeMarca(a) {
  return Boolean(
    a.querySelector("img") ||
      a.closest("#repdimar-app-apagada, #repdimar-auth-overlay, .repdimar-ayuda-fab-root")
  );
}

function aplicarVisibilidadPantallas() {
  document.querySelectorAll("a[href]").forEach((a) => {
    const archivo = normalizarHref(a.getAttribute("href") || "");
    const id = PAGINA_A_PANTALLA[archivo];
    if (a.id === "oops-inicio" || !id || enlaceDeMarca(a)) return;
    const oculta = !pantallaPermitida(pantallasAcceso.get(id));
    a.classList.toggle("repdimar-pantalla-oculta", oculta);
    if (oculta) a.setAttribute("hidden", "");
    else if (!a.classList.contains("repdimar-app-oculta")) a.removeAttribute("hidden");
  });
  document.querySelectorAll(".idx-links").forEach((caja) => {
    const enlaces = [...caja.querySelectorAll("a[href]")];
    const vacia = enlaces.length > 0 && enlaces.every((a) => a.hidden || a.classList.contains("repdimar-pantalla-oculta"));
    caja.hidden = vacia;
  });
  document.documentElement.classList.add("repdimar-menu-listo");
  document.getElementById("repdimar-menu-previo")?.remove();
  const idActual = PAGINA_A_PANTALLA[nombrePaginaActual()];
  const bloqueada = Boolean(
    idActual && pantallasAcceso.has(idActual) && !pantallaPermitida(pantallasAcceso.get(idActual))
  );
  document.body.classList.toggle("repdimar-pantalla-bloqueada", bloqueada);
  if (bloqueada) llevarAOops();
}

function pantallaPermitida(p) {
  if (!p) return true;
  if (p.visible === false) return false;
  if (normRol(rolSesion) === "administrador") return true;
  if (p.roles == null) return true;
  if (!rolSesion) return true;
  return p.roles.some((r) => normRol(r) === rolSesion);
}

async function aplicarAccesoPantallas() {
  if (!estaRepdimarOnline()) return;
  if (typeof auth.authStateReady === "function") await auth.authStateReady();
  escucharPantallas();
  const u = auth.currentUser;
  if (!u || u.isAnonymous) {
    rolSesion = "";
    if (pantallasAcceso.size) aplicarVisibilidadPantallas();
    return;
  }
  try {
    const rol = await leerRolSesion();
    if (!rol) {
      if (!pantallasAcceso.size) soltarMenuCompleto();
      return;
    }
    rolSesion = rol;
    rolUsuarioVisible = etiquetaRol(rol);
    pintarTextosUsuario();
    actualizarContenidoPopoverSesion();
    guardarMenuAccesoLocal();
    if (pantallasAcceso.size) aplicarVisibilidadPantallas();
  } catch (e) {
    console.warn("pantallas por rol:", e);
  }
}

window.addEventListener(REPDIMAR_ONLINE_EVENT, () => {
  void aplicarAccesoPantallas();
});

const REFRESCO_MS = 12000;
let refrescoHasta = 0;

function msRefrescoRestantes() {
  if (!refrescoHasta) return 0;
  return Math.max(0, refrescoHasta - Date.now());
}

function textoDuracionExacta(ms) {
  const total = Math.max(0, ms);
  const centesimas = Math.floor(total / 10) % 100;
  const segundos = Math.floor(total / 1000) % 60;
  const minutos = Math.floor(total / 60000);
  const ss = String(segundos).padStart(2, "0");
  const cc = String(centesimas).padStart(2, "0");
  if (minutos > 0) return `${minutos}:${ss}.${cc}`;
  return `${segundos}.${cc}s`;
}

document.addEventListener("DOMContentLoaded", () => {
  const marcarScroll = () => {
    document.documentElement.classList.toggle("repdimar-scroll", window.scrollY > 8);
  };
  marcarScroll();
  window.addEventListener("scroll", marcarScroll, { passive: true });
  aplicarMenuAccesoLocal();
  if (!pantallasAcceso.size && !estaRepdimarOnline()) soltarMenuCompleto();
  iniciarControlOnline();
  let refresco = false;
  try {
    refresco = sessionStorage.getItem("repdimar-refresco-desconectar") === "1";
  } catch {
    refresco = false;
  }
  if (refresco) {
    let restante = REFRESCO_MS;
    try {
      const guardado = Number(sessionStorage.getItem("repdimar-refresco-inicio"));
      if (Number.isFinite(guardado) && guardado > 0) {
        const queda = REFRESCO_MS - (Date.now() - guardado);
        if (queda > 1000) restante = queda;
      }
    } catch {
      restante = REFRESCO_MS;
    }
    refrescoHasta = Date.now() + restante;
  }
  envolverChromeSitio();
  if (refresco) {
    const btnRefresco = document.getElementById("repdimar-nav-actualizar-btn");
    if (btnRefresco) {
      btnRefresco.disabled = true;
      btnRefresco.classList.add("is-busy");
    }
    const btnEstado = document.getElementById("repdimar-nav-online-btn");
    const terminarRefresco = () => {
      refrescoHasta = 0;
      try {
        sessionStorage.removeItem("repdimar-refresco-desconectar");
        sessionStorage.removeItem("repdimar-refresco-inicio");
      } catch {
        /* sin sessionStorage */
      }
      if (estaRepdimarOnline()) ponerOffline({ silencioso: true, motivo: "refresco" });
      const btnListo = document.getElementById("repdimar-nav-actualizar-btn");
      if (btnListo) {
        btnListo.disabled = false;
        btnListo.classList.remove("is-busy");
      }
    };
    const tickRefresco = () => {
      const rest = msRefrescoRestantes();
      const label = btnEstado?.querySelector(".repdimar-online-label");
      const mins = btnEstado?.querySelector(".repdimar-online-mins");
      const online = estaRepdimarOnline();
      if (btnEstado) {
        btnEstado.classList.toggle("is-online", online);
        btnEstado.classList.toggle("is-offline", !online);
      }
      if (label) label.textContent = online ? "Online" : "Offline";
      if (mins) {
        mins.hidden = false;
        mins.textContent = textoDuracionExacta(rest);
      }
      if (btnEstado) btnEstado.title = `Actualizando · quedan ${mins?.textContent || "0.00s"}`;
      if (rest <= 0) {
        terminarRefresco();
        return;
      }
      window.setTimeout(tickRefresco, 50);
    };
    tickRefresco();
  }
  try {
    initRepdimarAlertasGlobales();
  } catch (e) {
    console.error("alertas/chat:", e);
  }
  marcarNavActiva();
  void aplicarAccesoPantallas();
  void sincronizarAplicacionesMenu();
  mountRepdimarAyudaFab();
  mountRepdimarPlaneta();
});
