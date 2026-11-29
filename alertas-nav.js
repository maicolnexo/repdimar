/**
 * Panel de alertas Firestore en cualquier página con `nav-activa.js`.
 * Si `usuarios.html` ya incluye el popover completo, no hace nada (evita duplicar suscripción).
 */
import {
  addDoc,
  auth,
  collection,
  db,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDownloadURL,
  onSnapshot,
  query,
  serverTimestamp,
  storage,
  storageRef,
  Timestamp,
  updateDoc,
  uploadBytes,
  where,
} from "./firebase-init.js?v=actualiza2";
import { abrirCampos } from "./repdimar-cifrado.js?v=cifrado1";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";

const COLECCION_ALERTAS = "alertas";
/** Colección real de conversaciones y mensajes en repdimarcol. */
const COLECCION_CHAT = "alertas y mensajes";
const COLECCION_OPERATORS = "operators";
const CLOUDINARY_CLOUD_NAME = "k055u5wv";
const CLOUDINARY_UPLOAD_PRESET_KEY = "repdimar-cloudinary-upload-preset";
const CLOUDINARY_UPLOAD_PRESET_DEFAULT = "repdimar_unsigned";
const VIDA_ALERTA_REVISADA_MS = 10 * 60 * 1000;
const LS_CHAT_CACHE = "repdimar-chat-cache-v4";
const LS_NOTIF_ESCRITORIO = "repdimar-notif-escritorio";
const LS_CHATS_UI = "repdimar-chats-ui-v1";
const CHATS_APP_WIN_NAME = "repdimar-chats-app-v7";
const CHATS_APP_ANCHO_MIN = 360;
const CHATS_APP_ALTURA_MIN = 54;
const CHATS_APP_ALTURA_FALLBACK = 980;

/** Ancho objetivo del popup: más ancho (ya no angosto). */
function anchoObjetivoAppChats() {
  const screenW = anchoDisponiblePantalla();
  if (screenW > 800) return Math.max(CHATS_APP_ANCHO_MIN, Math.min(520, Math.floor(screenW * 0.30)));
  return CHATS_APP_ANCHO_MIN;
}

/** Altura objetivo del popup: ~94% de la pantalla. */
function alturaObjetivoAppChats() {
  const screenH = alturaDisponiblePantalla();
  if (screenH > 240) return Math.max(720, Math.floor(screenH * 0.94));
  return CHATS_APP_ALTURA_FALLBACK;
}
const CHAT_CACHE_MS = 30 * 24 * 60 * 60 * 1000;
const SVG_CAMPANA = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;
const SVG_CAMPANA_SILENCIO = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4 4l16 16"/></svg>`;
const SVG_MINIMIZAR = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>`;
const SVG_MAXIMIZAR = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>`;
const SVG_POPUP_SALIR = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="11" height="13" rx="1.5"/><path d="M9 8V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3"/><path d="M15 3l4 4M19 3v4h-4"/></svg>`;
const SVG_POPUP_DOCK = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16"/></svg>`;
const avisosBorradoAlerta = new Map();
const sellandoRevision = new Set();

let inicializado = false;
/** @type {"notificacion" | "mail"} */
let vistaAlertas = "notificacion";
/** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
let docsAlertas = [];
/** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
let docsChat = [];
/** @type {Map<string, { id: string, nombre: string, email: string, fotoUrl: string, cedula: string, telefono: string, rol: string, data: Record<string, unknown> }>} */
const operadoresChat = new Map();
/** Lista única (sin duplicar por email/id) para pintar contactos. */
let listaOperadoresChat = [];
/** @type {Map<string, string>} */
const fotosOperadorChat = new Map();
let operatorsChatIniciado = false;
/** @type {Promise<void> | null} */
let operatorsChatCarga = null;
let chatAbiertoId = "";
let chatBorrador = "";
let chatEmojiAbierto = false;
let chatEnviando = false;
/** @type {File | null} */
let chatArchivo = null;
let chatArchivoUrl = "";
let firmaChatPintada = "";
let chatPhonePos = { left: null, top: null };
let chatPhoneSize = { width: null, height: null };
/** Chat abierto minimizado (barra compacta; lista visible en la app). */
let chatPhoneMin = false;
let chatsListaMin = false;
let chatsListaPos = { left: null, top: null };
let chatsPrincipalMin = false;
try {
  chatsPrincipalMin = Boolean(JSON.parse(localStorage.getItem(LS_CHATS_UI) || "{}")?.principalMin);
} catch {
  chatsPrincipalMin = false;
}
let chatsPrincipalPos = { left: null, top: null };
/** @type {ReturnType<typeof setInterval> | null} */
let chatAppPosTimer = null;
/** @type {Window | null} ventana aparte (app) de la lista de chats */
let chatAppWin = null;
let vistaContactosNuevoChat = false;
let creandoChatNuevo = false;
/** Ids marcados leídos en esta sesión (burbuja inmediata sin esperar snapshot). */
const leidosLocalSesion = new Set();
/** @type {ReturnType<typeof setInterval> | null} */
let presenciaChatTimer = null;
const PRESENCIA_HEARTBEAT_MS = 25 * 1000;
const PRESENCIA_CHAT_FUTURO_MS = 30 * 1000;
const PRESENCIA_CHAT_RECIENTE_MS = 90 * 1000;
/** @type {Map<string, Record<string, unknown>[]>} */
const subhilos = new Map();
const subhilosPedidos = new Set();
/** Notificaciones de escritorio: evita avisar el estado inicial. */
let escritorioNotifListo = false;
/** @type {Set<string>} */
const escritorioNotifVistos = new Set();
/** @type {Map<string, number>} */
const escritorioNotifCooldown = new Map();
const ESCRITORIO_NOTIF_COOLDOWN_MS = 2500;

function leerCacheChat() {
  try {
    const raw = localStorage.getItem(LS_CHAT_CACHE);
    if (!raw) return { grupos: {}, abiertoId: "", pos: null, borrador: {} };
    const o = JSON.parse(raw);
    const grupos = o?.grupos && typeof o.grupos === "object" ? o.grupos : {};
    const ahora = Date.now();
    for (const clave of Object.keys(grupos)) {
      const g = grupos[clave];
      if (!g || ahora - Number(g.actualizadoEn || 0) > CHAT_CACHE_MS) delete grupos[clave];
    }
    return {
      grupos,
      abiertoId: String(o?.abiertoId || ""),
      pos: o?.pos && typeof o.pos === "object" ? o.pos : null,
      borrador: o?.borrador && typeof o.borrador === "object" ? o.borrador : {},
    };
  } catch {
    return { grupos: {}, abiertoId: "", pos: null, borrador: {} };
  }
}

function guardarCacheChat(parche = {}) {
  try {
    const actual = leerCacheChat();
    const next = {
      actualizadoEn: Date.now(),
      abiertoId: parche.abiertoId !== undefined ? parche.abiertoId : chatAbiertoId || actual.abiertoId,
      pos: parche.pos !== undefined ? parche.pos : chatPhonePos.left != null ? chatPhonePos : actual.pos,
      borrador: { ...actual.borrador, ...(parche.borrador || {}) },
      grupos: { ...actual.grupos, ...(parche.grupos || {}) },
    };
    if (parche.quitarClave) delete next.grupos[parche.quitarClave];
    localStorage.setItem(LS_CHAT_CACHE, JSON.stringify(next));
  } catch (e) {
    console.warn("cache chat:", e);
  }
}

function serializarMensajeCache(m) {
  return {
    texto: String(m?.texto || ""),
    autor: String(m?.autor || ""),
    en: Number(m?.en || 0),
    propia: Boolean(m?.propia),
    medio: m?.medio
      ? {
          url: String(m.medio.url || ""),
          tipo: String(m.medio.tipo || "archivo"),
          nombre: String(m.medio.nombre || ""),
          mime: String(m.medio.mime || ""),
        }
      : null,
  };
}

function persistirGruposEnCache(grupos) {
  if (!grupos?.length) return;
  const mapa = {};
  for (const g of grupos) {
    mapa[g.clave] = {
      clave: g.clave,
      nombre: g.nombre,
      actualizadoEn: Date.now(),
      rutas: (g.snaps || []).map((s) => s.ref?.path).filter(Boolean),
      mensajes: (g.mensajes || []).map(serializarMensajeCache),
    };
  }
  guardarCacheChat({ grupos: mapa });
}

function fusionarMensajesCache(vivos, cacheados) {
  const vistos = new Set();
  const out = [];
  for (const m of [...(cacheados || []), ...(vivos || [])]) {
    const n = serializarMensajeCache(m);
    if (!n.texto && !n.medio?.url) continue;
    const firma = `${n.texto}|${n.medio?.url || ""}|${n.en || 0}`;
    if (vistos.has(firma)) continue;
    vistos.add(firma);
    out.push(n);
  }
  out.sort((a, b) => (a.en || 0) - (b.en || 0));
  return out;
}

function gruposDesdeCache() {
  const cache = leerCacheChat();
  return Object.values(cache.grupos)
    .map((g) => ({
      clave: g.clave,
      nombre: g.nombre || "Chat",
      snaps: [],
      mensajes: Array.isArray(g.mensajes) ? g.mensajes.map(serializarMensajeCache) : [],
      rutas: Array.isArray(g.rutas) ? g.rutas : [],
      desdeCache: true,
    }))
    .filter((g) => g.mensajes.length || g.rutas.length)
    .sort((a, b) => (b.mensajes[b.mensajes.length - 1]?.en || 0) - (a.mensajes[a.mensajes.length - 1]?.en || 0));
}

function restaurarEstadoChatDesdeCache() {
  const cache = leerCacheChat();
  if (!chatAbiertoId && cache.abiertoId) chatAbiertoId = cache.abiertoId;
  if (chatPhonePos.left == null && cache.pos && Number.isFinite(cache.pos.left) && Number.isFinite(cache.pos.top)) {
    chatPhonePos = { left: cache.pos.left, top: cache.pos.top };
  }
  if (!chatBorrador && chatAbiertoId && cache.borrador?.[chatAbiertoId]) {
    chatBorrador = String(cache.borrador[chatAbiertoId] || "");
  }
  const ui = leerChatsUi();
  chatsPrincipalMin = Boolean(ui.principalMin);
  if (Number.isFinite(ui.left) && Number.isFinite(ui.top)) {
    chatsPrincipalPos = { left: ui.left, top: ui.top };
  }
}

const EMOJIS_CHAT = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "😘", "😎", "🤔", "😅",
  "😢", "😭", "😡", "👍", "👎", "🙏", "👏", "🔥", "✅", "❌",
  "⭐", "❤️", "💚", "👋", "🤝", "💡", "📍", "⏰", "📦", "📷",
  "📎", "🚚", "⚖️", "♻️", "💰",
];
const CHAT_ARCHIVO_MAX = 8 * 1024 * 1024;

const ESTADOS_GENERALES = [
  ["aprobada", "Aprobado"],
  ["rechazada", "Rechazado"],
  ["pendiente", "Pendiente"],
  ["revision", "En revisión"],
];

/** true = chat como panel grande en la misma página (tamaño por CSS; el popup del SO no respeta alto/ancho). */
let chatAppModoPanel = false;
/** Evita que pagehide del document.write/init cierre el popup al nacer. */
let chatAppPopupListo = false;

function esPopupExternoChats() {
  return Boolean(chatAppWin && chatAppWin !== window && !chatAppWin.closed);
}

function chatAppActiva() {
  if (chatAppModoPanel) return true;
  return esPopupExternoChats();
}

function $(id) {
  // En popup externo NO caer a la página principal (rompe el modo emergente).
  if (esPopupExternoChats()) {
    try {
      return chatAppWin.document.getElementById(id);
    } catch {
      return null;
    }
  }
  return document.getElementById(id);
}

/** Documento donde vive la UI del chat (PiP/popup o página). */
function docUiChat(desde) {
  if (desde?.ownerDocument) return desde.ownerDocument;
  if (esPopupExternoChats()) return chatAppWin.document;
  return document;
}

/** createElement en el documento correcto (PiP rechaza nodos ajenos). */
function elChat(tagName, desde) {
  return docUiChat(desde).createElement(tagName);
}

function hostAppChats() {
  if (chatAppModoPanel) return document.body;
  return chatAppActiva() ? chatAppWin.document.body : document.body;
}

function clampPanelPos(left, top, w, h) {
  const maxL = Math.max(8, window.innerWidth - w - 8);
  const maxT = Math.max(8, window.innerHeight - h - 8);
  const L = Math.min(maxL, Math.max(8, left));
  const T = Math.min(maxT, Math.max(8, top));
  return { left: L, top: T, bottom: T + h };
}

function aplicarTamanoCssPanelChats(minimizada) {
  const win = document.getElementById("repdimar-chats-principal");
  if (!win || !chatAppModoPanel) return;
  const ui = leerChatsUi();
  // Ancho ajustable: parte del guardado y respeta límites de pantalla.
  const minW = minimizada ? 260 : 300;
  const maxW = Math.max(minW, Math.floor(window.innerWidth * 0.92));
  const baseW = Number(ui.width) || anchoObjetivoAppChats();
  const w = Math.min(maxW, Math.max(minW, baseW));
  const h = minimizada
    ? CHATS_APP_ALTURA_MIN
    : Math.min(alturaObjetivoAppChats(), Math.floor(window.innerHeight * 0.92));
  win.style.setProperty("--chats-panel-w", `${w}px`);
  win.style.setProperty("--chats-panel-h", `${h}px`);
  win.style.width = `${w}px`;
  win.style.height = `${h}px`;
  win.classList.toggle("is-min", Boolean(minimizada));
  win.classList.add("is-app", "is-panel");

  let left;
  let top;
  let bottom;

  if (minimizada) {
    // La barra reducida vuelve SIEMPRE al sitio donde el usuario la dejó.
    if (Number.isFinite(ui.minLeft) && Number.isFinite(ui.minTop)) {
      left = ui.minLeft;
      top = ui.minTop;
      bottom = Number.isFinite(ui.minBottom) ? ui.minBottom : ui.minTop + h;
    } else if (Number.isFinite(ui.minLeft) && Number.isFinite(ui.minBottom)) {
      left = ui.minLeft;
      bottom = ui.minBottom;
      top = bottom - h;
    } else if (win && !win.hidden) {
      const rect = win.getBoundingClientRect();
      if (rect.height > 0) {
        left = rect.left;
        bottom = rect.top + rect.height;
        top = bottom - h;
      }
    }
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      left = Number.isFinite(ui.left) ? ui.left : Math.max(8, window.innerWidth - w - 16);
      bottom = Number.isFinite(ui.bottom) ? ui.bottom : window.innerHeight - 16;
      top = bottom - h;
    }
  } else {
    // Maximizar: crecer hacia arriba desde el borde inferior actual / de la barra.
    if (win && !win.hidden) {
      const rect = win.getBoundingClientRect();
      if (rect.height > 0) {
        left = rect.left;
        bottom = rect.top + rect.height;
      }
    }
    if (!Number.isFinite(bottom)) {
      bottom = Number.isFinite(ui.minBottom)
        ? ui.minBottom
        : Number.isFinite(ui.bottom)
          ? ui.bottom
          : window.innerHeight - 16;
    }
    if (!Number.isFinite(left)) {
      left = Number.isFinite(ui.minLeft)
        ? ui.minLeft
        : Number.isFinite(ui.left)
          ? ui.left
          : Math.max(8, window.innerWidth - w - 16);
    }
    top = bottom - h;
  }

  const pos = clampPanelPos(left, top, w, h);
  left = pos.left;
  top = pos.top;
  bottom = pos.bottom;

  win.style.left = `${left}px`;
  win.style.top = `${top}px`;
  win.style.right = "auto";
  win.style.bottom = "auto";
  chatsPrincipalPos = { left, top };

  const patch = {
    left,
    top,
    bottom,
    width: w,
    principalMin: Boolean(minimizada),
    anchorBottom: bottom >= window.innerHeight - 120,
  };
  if (minimizada) {
    // Persistir sitio de la barra reducida.
    patch.minLeft = left;
    patch.minTop = top;
    patch.minBottom = bottom;
  } else {
    patch.height = h;
  }
  guardarChatsUi(patch);
  cablearArrastrePanelChats(win);
  cablearResizePanelChats(win);
  actualizarBotonPopupChats(win);
}

function cablearArrastrePanelChats(win) {
  if (!win || !chatAppModoPanel) return;
  const asa = win.querySelector("[data-asa]");
  if (!asa) return;
  if (win.dataset.dragPanelCableado === "1") return;
  habilitarArrastreVentana(win, asa, (left, top) => {
    const hNow = win.offsetHeight || CHATS_APP_ALTURA_MIN;
    const bottom = top + hNow;
    chatsPrincipalPos = { left, top };
    const patch = {
      left,
      top,
      bottom,
      anchorBottom: bottom >= window.innerHeight - 120,
    };
    // Si está reducida, ese sitio es el que debe recordar al volver a minimizar.
    if (chatsPrincipalMin || win.classList.contains("is-min")) {
      patch.minLeft = left;
      patch.minTop = top;
      patch.minBottom = bottom;
      patch.principalMin = true;
    }
    guardarChatsUi(patch);
  });
  win.dataset.dragPanelCableado = "1";
}

function cablearResizePanelChats(win) {
  if (!win || !chatAppModoPanel) return;
  if (win.dataset.resizePanelCableado === "1") return;

  const EDGE = 10;
  let redimensionando = false;
  let lado = ""; // "left" | "right"
  let startX = 0;
  let startLeft = 0;
  let startTop = 0;
  let startWidth = 0;
  let startHeight = 0;

  const maxAncho = () => Math.max(280, Math.floor(window.innerWidth * 0.92));
  const minAncho = () => (chatsPrincipalMin || win.classList.contains("is-min") ? 240 : 300);

  const aplicarCursor = (ev) => {
    if (redimensionando) return;
    const r = win.getBoundingClientRect();
    const cercaIzq = Math.abs(ev.clientX - r.left) <= EDGE;
    const cercaDer = Math.abs(ev.clientX - r.right) <= EDGE;
    if ((cercaIzq || cercaDer) && !ev.target.closest("button, input, textarea, a")) {
      win.style.cursor = "ew-resize";
    } else {
      win.style.cursor = "";
    }
  };

  const onDown = (ev) => {
    if (!chatAppModoPanel) return;
    if (ev.button !== 0) return;
    if (ev.target.closest("button, input, textarea, a")) return;
    const r = win.getBoundingClientRect();
    const cercaIzq = Math.abs(ev.clientX - r.left) <= EDGE;
    const cercaDer = Math.abs(ev.clientX - r.right) <= EDGE;
    if (!cercaIzq && !cercaDer) return;

    redimensionando = true;
    lado = cercaIzq ? "left" : "right";
    startX = ev.clientX;
    startLeft = r.left;
    startTop = r.top;
    startWidth = r.width;
    startHeight = r.height;
    win.classList.add("is-resizing");
    win.style.cursor = "ew-resize";
    try { document.body.style.cursor = "ew-resize"; } catch {}
    ev.preventDefault();
    ev.stopPropagation();
  };

  const onMove = (ev) => {
    if (!redimensionando) {
      aplicarCursor(ev);
      return;
    }
    const dx = ev.clientX - startX;
    let width = lado === "right" ? startWidth + dx : startWidth - dx;
    width = Math.max(minAncho(), Math.min(maxAncho(), width));

    let left = startLeft;
    if (lado === "left") left = startLeft + (startWidth - width);
    const top = startTop;
    const pos = clampPanelPos(left, top, width, startHeight);

    win.style.setProperty("--chats-panel-w", `${Math.round(width)}px`);
    win.style.width = `${Math.round(width)}px`;
    win.style.left = `${Math.round(pos.left)}px`;
    win.style.top = `${Math.round(pos.top)}px`;
    win.style.right = "auto";
    win.style.bottom = "auto";
    chatsPrincipalPos = { left: pos.left, top: pos.top };

    const patch = {
      width: Math.round(width),
      left: Math.round(pos.left),
      top: Math.round(pos.top),
      bottom: Math.round(pos.bottom),
      anchorBottom: pos.bottom >= window.innerHeight - 120,
    };
    if (chatsPrincipalMin || win.classList.contains("is-min")) {
      patch.minLeft = patch.left;
      patch.minTop = patch.top;
      patch.minBottom = patch.bottom;
    }
    guardarChatsUi(patch);
  };

  const onUp = () => {
    if (!redimensionando) return;
    redimensionando = false;
    lado = "";
    win.classList.remove("is-resizing");
    win.style.cursor = "";
    try { document.body.style.cursor = ""; } catch {}
  };

  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  win.dataset.resizePanelCableado = "1";
}
function actualizarBotonPopupChats(winEl) {
  const win = winEl || $("repdimar-chats-principal");
  const btn = win?.querySelector("#repdimar-chats-popup-modo");
  if (!btn) return;
  const enPopup = esPopupExternoChats();
  btn.hidden = false;
  btn.innerHTML = enPopup ? SVG_POPUP_DOCK : SVG_POPUP_SALIR;
  btn.title = enPopup ? "Volver al panel en la página" : "Abrir como ventana emergente";
  btn.setAttribute("aria-label", btn.title);
  btn.classList.toggle("is-popup", enPopup);
  btn.classList.toggle("is-panel-mode", !enPopup);
}

function ocultarPanelChatsEnPagina() {
  const principal = document.getElementById("repdimar-chats-principal");
  if (principal) {
    principal.hidden = true;
    principal.classList.remove("is-app", "is-panel", "is-min");
    principal.style.removeProperty("--chats-panel-w");
    principal.style.removeProperty("--chats-panel-h");
  }
  document.getElementById("repdimar-chat-phone")?.remove();
}

function avisarPopupBloqueadoChats() {
  const msg = "El navegador bloqueó la ventana emergente. Permite popups para este sitio e inténtalo de nuevo.";
  try {
    window.alert(msg);
  } catch {
    try {
      console.warn(msg);
    } catch {
      /* ignore */
    }
  }
}

async function sacarChatsAPopupExterno() {
  if (esPopupExternoChats()) {
    try {
      chatAppWin.focus();
    } catch {
      /* ignore */
    }
    return;
  }
  const min = Boolean(chatsPrincipalMin);
  // Abrir popup en el mismo gesto del click (si no, el navegador lo bloquea).
  chatAppModoPanel = false;
  let popup = null;
  try {
    popup = abrirAppChatsPopup();
  } catch (e) {
    console.warn("abrirAppChatsPopup:", e);
    popup = null;
  }
  if (!popup || popup.closed) {
    chatAppPopupListo = false;
    chatAppModoPanel = true;
    chatAppWin = window;
    aplicarTamanoCssPanelChats(min);
    avisarPopupBloqueadoChats();
    return;
  }
  ocultarPanelChatsEnPagina();
  chatAppWin = popup;
  chatAppModoPanel = false;
  chatAppPopupListo = true;
  // UI nueva dentro del popup (no reutilizar el nodo de la página).
  let win = null;
  try {
    win = asegurarVentanaPrincipalChats();
    win.hidden = false;
    win.classList.add("is-app");
    win.classList.remove("is-panel", "is-min");
    popup.document.body.appendChild(win);
    setChatsPrincipalMin(min);
    aplicarMinimizadoVentanaPrincipalChats();
    pintarVentanaPrincipalChats();
    actualizarBotonPopupChats(win);
    popup.focus();
  } catch (e) {
    console.warn("montar chat en popup:", e);
    try {
      popup.close();
    } catch {
      /* ignore */
    }
    chatAppPopupListo = false;
    chatAppModoPanel = true;
    chatAppWin = window;
    aplicarTamanoCssPanelChats(min);
    avisarPopupBloqueadoChats();
  }
}

async function volverChatsAPanelPagina() {
  const min = Boolean(chatsPrincipalMin);
  if (esPopupExternoChats()) {
    try {
      guardarPosicionAppChats();
    } catch {
      /* ignore */
    }
    const popup = chatAppWin;
    try {
      popup.removeEventListener("pagehide", alCerrarAppChats);
      popup.removeEventListener("beforeunload", alCerrarAppChats);
    } catch {
      /* ignore */
    }
    chatAppWin = null;
    try {
      popup.close();
    } catch {
      /* ignore */
    }
  }
  chatAppWin = window;
  chatAppModoPanel = true;
  // Limpiar restos en el documento principal y recrear panel.
  ocultarPanelChatsEnPagina();
  const win = asegurarVentanaPrincipalChats();
  win.hidden = false;
  document.body.appendChild(win);
  setChatsPrincipalMin(min);
  aplicarMinimizadoVentanaPrincipalChats();
  pintarVentanaPrincipalChats();
  actualizarBotonPopupChats(win);
}

async function alternarModoPopupChats() {
  if (esPopupExternoChats()) await volverChatsAPanelPagina();
  else await sacarChatsAPopupExterno();
}

function copiarEstilosAVentana(destino) {
  const head = destino.document.head;
  const docDest = destino.document;
  head.replaceChildren();
  const base = docDest.createElement("base");
  base.href = document.baseURI;
  head.appendChild(base);
  for (const nodo of document.querySelectorAll('link[rel="stylesheet"], style')) {
    if (nodo.tagName === "LINK") {
      const link = docDest.createElement("link");
      link.rel = "stylesheet";
      link.href = nodo.href;
      if (nodo.media) link.media = nodo.media;
      head.appendChild(link);
      continue;
    }
    const style = docDest.createElement("style");
    style.textContent = nodo.textContent || "";
    head.appendChild(style);
  }
  const extra = docDest.createElement("style");
  extra.textContent = `
    html.chat-pip-root, body.chat-pip-body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #0c120e; overflow: hidden;
    }
    /* Nunca transparente: el popup del navegador rellena con blanco. */
    html.chat-pip-root.is-chats-min,
    body.chat-pip-body.is-chats-min {
      background: #0c120e !important;
    }
    body.chat-pip-body .chat-principal,
    body.chat-pip-body .chat-principal.is-app {
      position: static !important;
      inset: auto !important;
      left: auto !important;
      top: auto !important;
      right: auto !important;
      bottom: auto !important;
      width: 100% !important;
      height: 100% !important;
      min-height: 100% !important;
      max-height: none !important;
      border-radius: 0 !important;
      border: 0 !important;
      box-shadow: none !important;
      background: #0c120e !important;
    }
    body.chat-pip-body .chat-principal-body {
      flex: 1 1 auto !important;
      min-height: 0 !important;
      overflow: auto !important;
    }
    body.chat-pip-body .chat-principal.is-min {
      width: 100% !important;
      height: auto !important;
      max-height: none !important;
      opacity: 0.32;
      transition: opacity 0.22s ease;
      background: transparent !important;
    }
    body.chat-pip-body .chat-principal.is-min .chat-principal-head {
      background: linear-gradient(180deg, rgba(7, 94, 84, 0.55), rgba(6, 78, 71, 0.45));
    }
    body.chat-pip-body .chat-principal.is-min:hover,
    body.chat-pip-body .chat-principal.is-min:focus-within {
      opacity: 1;
    }
    body.chat-pip-body .chat-principal.is-min:hover .chat-principal-head,
    body.chat-pip-body .chat-principal.is-min:focus-within .chat-principal-head {
      background: linear-gradient(180deg, #075e54, #064e47);
    }
    body.chat-pip-body .chat-principal.is-min .chat-principal-buscar,
    body.chat-pip-body .chat-principal.is-min .chat-principal-body,
    body.chat-pip-body .chat-principal.is-min .chats-ventana-foot {
      display: none !important;
    }
    body.chat-pip-body .chat-principal-head .chats-ventana-min {
      display: grid !important;
      place-items: center;
      visibility: visible !important;
      opacity: 1 !important;
    }
    body.chat-pip-body .chats-ventana-cuenta.is-alerta {
      display: inline-block !important;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: #d4a017;
      color: #1a1404;
      font-size: 0.68rem;
      font-weight: 800;
      line-height: 18px;
      text-align: center;
    }
    body.chat-pip-body .chats-ventana-cuenta:empty,
    body.chat-pip-body .chats-ventana-cuenta[hidden] {
      display: none !important;
    }
    body.chat-pip-body .chat-fila-badge {
      flex: 0 0 auto;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: #d4a017;
      color: #1a1404;
      font-size: 0.68rem;
      font-style: normal;
      font-weight: 800;
      line-height: 20px;
      text-align: center;
    }
    body.chat-pip-body .chat-fila-badge[hidden],
    body.chat-pip-body .chat-fila-badge:empty {
      display: none !important;
    }
    body.chat-pip-body .chat-principal-body {
      min-height: 0;
      flex: 1;
    }
    body.chat-pip-body .chat-phone-flotante {
      position: static !important;
      inset: auto !important;
      width: 100% !important;
      height: 100% !important;
      max-width: none !important;
      right: auto !important;
      bottom: auto !important;
      left: auto !important;
      top: auto !important;
    }
    body.chat-pip-body .chat-phone,
    body.chat-pip-body .chat-phone-bezel,
    body.chat-pip-body .chat-ventana {
      width: 100%;
      height: 100%;
      max-height: none;
      border-radius: 0;
    }
    body.chat-pip-body .chat-phone-notch,
    body.chat-pip-body .chat-phone-home {
      display: none;
    }
    body.chat-pip-body .chat-ventana-acciones {
      display: flex !important;
      flex-direction: row !important;
      align-items: center;
      gap: 4px;
      margin-left: auto;
      flex: 0 0 auto;
    }
    body.chat-pip-body .chat-phone-min,
    body.chat-pip-body .chat-phone-cerrar {
      display: grid !important;
      place-items: center;
      width: 32px;
      height: 32px;
      min-width: 32px;
      visibility: visible !important;
      opacity: 1 !important;
      border: 0;
      border-radius: 50%;
      background: rgba(0, 0, 0, 0.28);
      color: #fff;
      font-size: 1.05rem;
      font-weight: 800;
      cursor: pointer;
      flex: 0 0 32px;
    }
    .chat-contacto-avatar,
    .chat-avatar,
    .chat-fila,
    .chat-fila-wrap,
    .chat-lista {
      position: relative !important;
      overflow: visible !important;
    }
    .chat-fila {
      grid-template-columns: 64px minmax(0, 1fr) !important;
      padding: 14px 8px 14px 14px !important;
      align-items: center !important;
    }
    .chat-principal-body {
      padding: 6px 4px 12px;
    }
  `;
  head.appendChild(extra);
}

function retirarUiChatDeApp() {
  const docApp = chatAppWin?.document;
  if (!docApp) return;
  for (const id of ["repdimar-chats-principal", "repdimar-chat-phone"]) {
    const el = docApp.getElementById(id);
    if (!el) continue;
    el.hidden = true;
    el.classList.remove("is-app", "is-pip");
    try {
      document.body.appendChild(el);
    } catch {
      el.remove();
    }
  }
}

function alCerrarAppChats() {
  // Ignorar pagehide durante la creación del popup (document vacío / init).
  if (!chatAppPopupListo) return;
  try {
    if (esPopupExternoChats()) guardarPosicionAppChats();
  } catch {
    /* ignore */
  }
  try {
    retirarUiChatDeApp();
  } catch {
    /* ignore */
  }
  chatAppPopupListo = false;
  chatAppWin = null;
  chatAppModoPanel = false;
  chatAbiertoId = "";
  firmaChatPintada = "";
  // Conservar preferencia de minimizado en localStorage.
  chatsPrincipalMin = Boolean(leerChatsUi().principalMin);
  const principal = document.getElementById("repdimar-chats-principal");
  if (principal) {
    principal.hidden = true;
    principal.classList.remove("is-app", "is-panel", "is-min");
  }
  document.getElementById("repdimar-chat-phone")?.remove();
  const tabs = document.getElementById("repdimar-chats-tabs");
  tabs?.querySelectorAll("button[data-vista]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.getAttribute("data-vista") === "notificacion");
  });
}

function alturaDisponiblePantalla() {
  try {
    return Number(window.screen?.availHeight || window.screen?.height || 0) || 0;
  } catch {
    return 0;
  }
}

function ventanaCercaDelBordeInferior(pos) {
  if (!pos || !Number.isFinite(pos.top) || !Number.isFinite(pos.height)) return false;
  const screenH = alturaDisponiblePantalla();
  if (!screenH) return false;
  const bottom = pos.top + pos.height;
  return bottom >= screenH - 96;
}

function anchoDisponiblePantalla() {
  try {
    return Number(window.screen?.availWidth || window.screen?.width || 0) || 0;
  } catch {
    return 0;
  }
}

function leerChatsUi() {
  try {
    const o = JSON.parse(localStorage.getItem(LS_CHATS_UI) || "{}");
    const num = (v, def = null) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : def;
    };
    const hObj = alturaObjetivoAppChats();
    const wObj = anchoObjetivoAppChats();
    let height = num(o?.height, hObj);
    let width = num(o?.width, wObj);
    // Mantener el último ancho ajustado por usuario; solo migrar si no había tamaño previo.
    if (!o?.tamanoForzadoV8 || height < hObj) height = hObj;
    if (!o?.tamanoForzadoV8 && (!Number.isFinite(width) || width <= 0)) width = wObj;
    return {
      principalOpen: Boolean(o?.principalOpen),
      principalMin: Boolean(o?.principalMin),
      left: num(o?.left),
      top: num(o?.top),
      bottom: num(o?.bottom),
      // Posición persistente de la barra minimizada (donde el usuario la dejó).
      minLeft: num(o?.minLeft),
      minTop: num(o?.minTop),
      minBottom: num(o?.minBottom),
      width,
      height,
      tamanoForzadoV8: true,
      // Por defecto anclar abajo: min/max conservan el borde inferior y abren hacia arriba.
      anchorBottom: o?.anchorBottom == null ? true : Boolean(o.anchorBottom),
    };
  } catch {
    return {
      principalOpen: false,
      principalMin: false,
      left: null,
      top: null,
      bottom: null,
      minLeft: null,
      minTop: null,
      minBottom: null,
      width: anchoObjetivoAppChats(),
      height: alturaObjetivoAppChats(),
      tamanoForzadoV8: true,
      anchorBottom: true,
    };
  }
}

function guardarChatsUi(parche = {}) {
  try {
    const actual = leerChatsUi();
    localStorage.setItem(LS_CHATS_UI, JSON.stringify({ ...actual, ...parche, actualizadoEn: Date.now() }));
  } catch {
    /* ignore */
  }
}

function setChatsPrincipalMin(valor) {
  chatsPrincipalMin = Boolean(valor);
  guardarChatsUi({ principalMin: chatsPrincipalMin });
}

function setChatsPrincipalOpen(valor) {
  guardarChatsUi({ principalOpen: Boolean(valor) });
}

function getChatsPrincipalOpen() {
  try {
    return Boolean(JSON.parse(localStorage.getItem(LS_CHATS_UI) || "{}")?.principalOpen);
  } catch {
    return false;
  }
}

function leerPosicionActualAppChats() {
  if (!chatAppActiva()) return null;
  try {
    const left = Number(chatAppWin.screenX ?? chatAppWin.screenLeft);
    const top = Number(chatAppWin.screenY ?? chatAppWin.screenTop);
    const width = Number(chatAppWin.outerWidth || chatAppWin.innerWidth || 0);
    const height = Number(chatAppWin.outerHeight || chatAppWin.innerHeight || 0);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { left, top, width, height, bottom: top + height };
  } catch {
    return null;
  }
}

/** Ancla estable: left + bottom. Al cambiar altura, top = bottom - height (abre hacia arriba). */
function resolverAnclaPosicionChats(actual, ui) {
  let left =
    (Number.isFinite(actual?.left) ? actual.left : null) ??
    (Number.isFinite(ui?.left) ? ui.left : null) ??
    (Number.isFinite(chatsPrincipalPos.left) ? chatsPrincipalPos.left : null);
  let bottom =
    (Number.isFinite(actual?.bottom) ? actual.bottom : null) ??
    (Number.isFinite(ui?.bottom) ? ui.bottom : null);
  if (!Number.isFinite(bottom)) {
    const top =
      (Number.isFinite(actual?.top) ? actual.top : null) ??
      (Number.isFinite(ui?.top) ? ui.top : null) ??
      (Number.isFinite(chatsPrincipalPos.top) ? chatsPrincipalPos.top : null);
    const h =
      (Number.isFinite(actual?.height) && actual.height > 0 ? actual.height : null) ??
      (chatsPrincipalMin ? CHATS_APP_ALTURA_MIN : Math.max(alturaObjetivoAppChats(), Number(ui?.height) || alturaObjetivoAppChats()));
    if (Number.isFinite(top)) bottom = top + h;
  }
  return { left, bottom };
}

function clampPosicionAppChats(left, top, width, height) {
  const screenH = alturaDisponiblePantalla();
  const screenW = anchoDisponiblePantalla();
  const topClamped = screenH ? Math.max(0, Math.min(top, Math.max(0, screenH - height))) : Math.max(0, top);
  const leftClamped = screenW ? Math.max(0, Math.min(left, Math.max(0, screenW - width))) : Math.max(0, left);
  return { left: leftClamped, top: topClamped, bottom: topClamped + height };
}

function moverYRedimensionarAppChats(left, bottom, width, height) {
  if (!chatAppActiva()) return null;
  if (!Number.isFinite(left) || !Number.isFinite(bottom)) return null;
  const topRaw = bottom - height;
  const clamped = clampPosicionAppChats(left, topRaw, width, height);
  try {
    chatAppWin.resizeTo(Math.round(width), Math.round(height));
    chatAppWin.moveTo(Math.round(clamped.left), Math.round(clamped.top));
  } catch {
    /* ignore */
  }
  chatsPrincipalPos = { left: clamped.left, top: clamped.top };
  return clamped;
}

function guardarPosicionAppChats() {
  // En modo panel se guarda con CSS/drag/resize, no con screenX/screenY de la pestaña.
  if (chatAppModoPanel) return;
  const pos = leerPosicionActualAppChats();
  if (!pos) return;
  const min = Boolean(chatsPrincipalMin);
  const hObj = alturaObjetivoAppChats();
  const wObj = anchoObjetivoAppChats();
  const patch = {
    left: pos.left,
    top: pos.top,
    bottom: pos.bottom,
    principalMin: min,
    anchorBottom: true,
    tamanoForzadoV8: true,
  };
  if (!min && pos.height >= 120) {
    patch.width = Math.max(300, Number(pos.width) || Number(ui.width) || wObj);
    patch.height = Math.max(hObj, pos.height || hObj);
  }
  guardarChatsUi(patch);
  chatsPrincipalPos = { left: pos.left, top: pos.top };
}

function forzarTamanoVentanaAppChats() {
  if (!chatAppActiva() || chatsPrincipalMin) return;
  const uiSize = leerChatsUi();
  const minW = 300;
  const maxW = Math.max(minW, Math.floor(window.innerWidth * 0.92));
  const w = Math.min(maxW, Math.max(minW, Number(uiSize.width) || anchoObjetivoAppChats()));
  const h = alturaObjetivoAppChats();
  if (chatAppModoPanel) {
    aplicarTamanoCssPanelChats(false);
    guardarChatsUi({ width: w, height: h, principalMin: false, tamanoForzadoV8: true, anchorBottom: true });
    return;
  }
  if (!esPopupExternoChats()) return;
  try {
    chatAppWin.resizeTo(w, h);
  } catch {
    /* ignore */
  }
  const ui = leerChatsUi();
  const ancla = resolverAnclaPosicionChats(leerPosicionActualAppChats(), ui);
  let left = ancla.left;
  let bottom = ancla.bottom;
  if (!Number.isFinite(left) || !Number.isFinite(bottom)) {
    const screenH = alturaDisponiblePantalla() || h + 40;
    const screenW = anchoDisponiblePantalla() || w + 40;
    left = Math.max(0, screenW - w - 24);
    bottom = Math.max(h, screenH - 24);
  }
  moverYRedimensionarAppChats(left, bottom, w, h);
  guardarChatsUi({
    width: w,
    height: h,
    left: Number.isFinite(left) ? left : undefined,
    bottom: Number.isFinite(bottom) ? bottom : undefined,
    principalMin: false,
    anchorBottom: true,
    tamanoForzadoV8: true,
  });
}

function aplicarPosicionGuardadaAppChats() {
  if (!chatAppActiva()) return;
  if (!chatsPrincipalMin) {
    forzarTamanoVentanaAppChats();
    return;
  }
  const ui = leerChatsUi();
  const h = CHATS_APP_ALTURA_MIN;
  const w = Math.min(420, anchoObjetivoAppChats());
  const ancla = resolverAnclaPosicionChats(null, ui);
  let left = ancla.left;
  let bottom = ancla.bottom;
  if (!Number.isFinite(left) || !Number.isFinite(bottom)) {
    const screenH = alturaDisponiblePantalla() || h + 40;
    const screenW = anchoDisponiblePantalla() || w + 40;
    left = Math.max(0, screenW - w - 24);
    bottom = Math.max(h, screenH - 24);
  }
  const colocada = moverYRedimensionarAppChats(left, bottom, w, h);
  if (!colocada) return;
  guardarChatsUi({
    left: colocada.left,
    top: colocada.top,
    bottom: colocada.bottom,
    width: w,
    height: h,
    principalMin: true,
    anchorBottom: true,
    tamanoForzadoV8: true,
  });
}

/** El navegador a veces ignora el primer moveTo; reintentar. */
function restaurarPosicionAppChatsConReintentos() {
  aplicarPosicionGuardadaAppChats();
  [50, 150, 350, 700].forEach((ms) => {
    setTimeout(() => {
      if (!chatAppActiva()) return;
      aplicarPosicionGuardadaAppChats();
    }, ms);
  });
}

/** Solo al abrir/restaurar la app: si la ventana ya está chica, alinear memoria. */
function sincronizarMinConTamanoAppChats() {
  if (!chatAppActiva() || chatsPrincipalMin) return;
  try {
    const h = Number(chatAppWin.innerHeight || 0);
    if (h > 0 && h < 120) setChatsPrincipalMin(true);
  } catch {
    /* ignore */
  }
}

function cablearSeguimientoPosicionAppChats(win) {
  if (!win || win.__repdimarPosCableado) return;
  win.__repdimarPosCableado = true;
  const guardar = () => guardarPosicionAppChats();
  try {
    win.addEventListener("resize", guardar);
    win.addEventListener("blur", guardar);
    win.document?.addEventListener("visibilitychange", guardar);
  } catch {
    /* ignore */
  }
  if (chatAppPosTimer) clearInterval(chatAppPosTimer);
  chatAppPosTimer = setInterval(() => {
    if (!chatAppActiva()) {
      if (chatAppPosTimer) clearInterval(chatAppPosTimer);
      chatAppPosTimer = null;
      return;
    }
    guardarPosicionAppChats();
  }, 1500);
}

function dimensionesInicialesAppChats() {
  const ui = leerChatsUi();
  if (ui.principalMin) {
    return { width: Math.min(420, anchoObjetivoAppChats()), height: CHATS_APP_ALTURA_MIN };
  }
  const h = alturaObjetivoAppChats();
  const minW = 300;
  const maxW = Math.max(minW, Math.floor(window.innerWidth * 0.92));
  const w = Math.min(maxW, Math.max(minW, Number(ui.width) || anchoObjetivoAppChats()));
  return {
    width: w,
    height: Math.max(h, Number(ui.height) || h),
  };
}

function abrirAppChatsPopup() {
  const ui = leerChatsUi();
  const dim = dimensionesInicialesAppChats();
  chatAppPopupListo = false;
  // Solo cerrar popup externo (nunca window.close() de la pestaña principal).
  if (esPopupExternoChats()) {
    try {
      chatAppWin.removeEventListener("pagehide", alCerrarAppChats);
      chatAppWin.removeEventListener("beforeunload", alCerrarAppChats);
      chatAppWin.close();
    } catch {
      /* ignore */
    }
  }
  chatAppWin = null;
  chatAppModoPanel = false;
  const screenW = anchoDisponiblePantalla() || dim.width + 40;
  const screenH = alturaDisponiblePantalla() || dim.height + 40;
  const left = Math.max(0, Math.round(screenW - dim.width - 24));
  const top = Math.max(0, Math.round(screenH - dim.height - 24));
  const features = `width=${dim.width},height=${dim.height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`;
  // Abrir YA (mismo gesto). Sin document.write: dispara pagehide y mata el popup.
  let popup = window.open("", `${CHATS_APP_WIN_NAME}-${Date.now()}`, `popup=yes,${features}`);
  if (!popup || popup.closed) {
    popup = window.open("", `${CHATS_APP_WIN_NAME}-b-${Date.now()}`, features);
  }
  if (!popup || popup.closed) return null;
  try {
    const doc = popup.document;
    doc.documentElement.className = "chat-pip-root";
    if (!doc.body) {
      doc.appendChild(doc.createElement("body"));
    }
    doc.body.className = "chat-pip-body";
    doc.title = "REPDIMAR Chats";
  } catch {
    try {
      popup.close();
    } catch {
      /* ignore */
    }
    return null;
  }
  chatAppWin = popup;
  try {
    copiarEstilosAVentana(popup);
  } catch {
    /* ignore */
  }
  popup.document.documentElement.className = "chat-pip-root";
  popup.document.body.className = "chat-pip-body";
  if (ui.principalMin) {
    popup.document.documentElement.classList.add("is-chats-min");
    popup.document.body.classList.add("is-chats-min");
  }
  popup.document.title = "REPDIMAR Chats";
  // Listeners DESPUÉS de preparar el documento.
  popup.addEventListener("pagehide", alCerrarAppChats);
  popup.addEventListener("beforeunload", alCerrarAppChats);
  cablearSeguimientoPosicionAppChats(popup);
  try {
    popup.resizeTo(dim.width, dim.height);
    popup.moveTo(left, top);
  } catch {
    /* ignore */
  }
  chatAppPopupListo = true;
  requestAnimationFrame(() => {
    if (!esPopupExternoChats()) return;
    try {
      popup.resizeTo(dim.width, dim.height);
      popup.moveTo(left, top);
      popup.focus();
    } catch {
      /* ignore */
    }
  });
  return popup;
}

async function asegurarAppChats(desdeGesto = false) {
  if (chatAppActiva()) {
    if (esPopupExternoChats()) cablearSeguimientoPosicionAppChats(chatAppWin);
    // No forzar tamaño al volver a tocar "Chats": debe respetar el ancho manual actual.
    if (chatAppModoPanel) aplicarTamanoCssPanelChats(Boolean(chatsPrincipalMin));
    return chatAppWin || window;
  }
  if (!desdeGesto) return null;
  // Panel en la misma página: el popup del navegador NO respeta width/height
  // (por eso se veía siempre angosto). Aquí el tamaño lo marca el CSS.
  chatAppModoPanel = true;
  chatAppWin = window;
  chatsPrincipalMin = Boolean(leerChatsUi().principalMin);
  aplicarTamanoCssPanelChats(chatsPrincipalMin);
  return window;
}

function cerrarAppChats() {
  if (!chatAppActiva()) {
    chatAppModoPanel = false;
    chatAppWin = null;
    const principal = document.getElementById("repdimar-chats-principal");
    if (principal) {
      principal.hidden = true;
      principal.classList.remove("is-app", "is-panel", "is-min");
    }
    document.getElementById("repdimar-chat-phone")?.remove();
    return;
  }
  try {
    if (esPopupExternoChats()) guardarPosicionAppChats();
  } catch {
    /* ignore */
  }
  const principal = document.getElementById("repdimar-chats-principal");
  if (principal) {
    principal.hidden = true;
    principal.classList.remove("is-app", "is-panel", "is-min");
    principal.style.removeProperty("--chats-panel-w");
    principal.style.removeProperty("--chats-panel-h");
    try {
      document.body.appendChild(principal);
    } catch {
      /* ignore */
    }
  }
  document.getElementById("repdimar-chat-phone")?.remove();
  if (esPopupExternoChats()) {
    retirarUiChatDeApp();
    try {
      chatAppWin.close();
    } catch {
      /* ignore */
    }
  }
  chatAppModoPanel = false;
  chatAppWin = null;
}

function mostrarListaEnAppChats() {
  const principal = $("repdimar-chats-principal");
  const phone = $("repdimar-chat-phone");
  if (phone) {
    if (typeof phone.__chatDragCleanup === "function") phone.__chatDragCleanup();
    phone.remove();
  }
  if (principal) {
    principal.hidden = false;
    principal.classList.toggle("is-app", chatAppActiva());
    if (chatAppActiva() && principal.parentElement !== chatAppWin.document.body) {
      chatAppWin.document.body.appendChild(principal);
    }
  }
  if (chatAppActiva()) {
    try {
      chatAppWin.document.title = "REPDIMAR Chats";
      chatAppWin.focus();
    } catch {
      /* ignore */
    }
  }
}

/** @param {Record<string, unknown>} data */
function fechaAlertaMs(data) {
  const d = data || {};
  const ts =
    d.en ??
    d.creadoEn ??
    d.createdAt ??
    d.fecha ??
    d.fechaHora ??
    d.hora ??
    d.timestamp ??
    d.actualizadoEn ??
    d.enviadoEn;
  if (ts && typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "number" && Number.isFinite(ts)) return ts;
  if (typeof ts === "object" && ts != null && "seconds" in ts) {
    const s = Number(/** @type {{ seconds?: number }} */ (ts).seconds);
    if (Number.isFinite(s)) return s * 1000;
  }
  return 0;
}

function idsMarcadoresSesion() {
  const yo = identidadRemitenteChat();
  const ids = [];
  const push = (v) => {
    const s = String(v || "").trim();
    if (!s) return;
    if (!ids.some((x) => x.toLowerCase() === s.toLowerCase())) ids.push(s);
  };
  push(yo.id);
  push(yo.documento || yo.id);
  push(auth.currentUser?.uid);
  push(yo.email);
  return ids;
}

function listaLeidaPor(data) {
  const raw = data?.leidaPor ?? data?.leidoPor ?? data?.leidosPor;
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v || "").trim()).filter(Boolean);
}

/**
 * Protocolo multi-app:
 * - Si yo estoy en leidaPor → leída solo para esta sesión/app.
 * - Chat y notificación: no usar leida global (otras apps siguen viéndola).
 * - Alertas legacy sin array leidaPor: caen al booleano leida.
 */
function esAlertaLeida(data, idDoc = "") {
  const idPlano = String(idDoc || "").trim();
  if (idPlano && leidosLocalSesion.has(idPlano)) return true;

  const d = data || {};
  const mios = idsMarcadoresSesion().map((x) => x.toLowerCase());
  const leidaPor = listaLeidaPor(d);
  if (mios.length && leidaPor.some((id) => mios.includes(id.toLowerCase()))) return true;

  const usaLeidaPor =
    Array.isArray(d.leidaPor) ||
    Array.isArray(d.leidoPor) ||
    Array.isArray(d.leidosPor) ||
    esConversacionRaiz(d) ||
    esNotificacionChat(d);
  if (usaLeidaPor) return false;

  const v = d.leida ?? d.leido ?? d.read ?? d.visto;
  return v === true || v === "true" || v === 1;
}

function chatNoLeidoParaMi(data, idDoc = "") {
  if (!esConversacionRaiz(data)) return false;
  return !esAlertaLeida(data, idDoc);
}

function coleccionDeSnapChat(snap) {
  const path = String(snap?.ref?.path || "");
  if (path.startsWith(`${COLECCION_CHAT}/`) || path.includes("alertas y mensajes/")) {
    return COLECCION_CHAT;
  }
  return COLECCION_ALERTAS;
}

/** Une mis ids en leidaPor sin poner leida:true (otras apps conservan el aviso). */
async function marcarDocumentoLeidoParaMi(snapOColeccion, idOpcional) {
  let coleccion = COLECCION_ALERTAS;
  let id = "";
  if (typeof snapOColeccion === "string") {
    coleccion = snapOColeccion;
    id = String(idOpcional || "").trim();
  } else if (snapOColeccion?.id) {
    id = String(snapOColeccion.id || "").trim();
    coleccion = coleccionDeSnapChat(snapOColeccion);
  }
  if (!id) return false;
  const mios = idsMarcadoresSesion();
  if (!mios.length) return false;

  let prev = [];
  try {
    if (snapOColeccion?.data) prev = listaLeidaPor(snapOColeccion.data() || {});
    else {
      const snap = await getDoc(doc(db, coleccion, id));
      if (!snap.exists()) return false;
      prev = listaLeidaPor(snap.data() || {});
    }
  } catch (e) {
    console.warn("leer leidaPor:", e);
    return false;
  }

  const unidos = [...prev];
  let cambio = false;
  for (const m of mios) {
    if (!unidos.some((x) => x.toLowerCase() === m.toLowerCase())) {
      unidos.push(m);
      cambio = true;
    }
  }
  if (!cambio) {
    leidosLocalSesion.add(id);
    return false;
  }

  leidosLocalSesion.add(id);
  try {
    await updateDoc(doc(db, coleccion, id), { leidaPor: unidos });
    return true;
  } catch (e) {
    console.warn("marcar leidaPor:", e);
    return false;
  }
}

export function clavesSolicitud(data, id) {
  const claves = [];
  const correo = String(data?.email || data?.correo || "")
    .trim()
    .toLowerCase();
  const cedula = String(data?.cedula || data?.documento || "").replace(/\D/g, "");
  const operador = String(data?.operadorId || data?.documentoOperador || data?.idOperario || "")
    .trim()
    .toLowerCase();
  const nombre = String(data?.nombre || data?.usuario || "")
    .trim()
    .toLowerCase();
  if (correo) claves.push(`correo:${correo}`);
  if (cedula) claves.push(`cedula:${cedula}`);
  if (operador && !operador.includes("@")) claves.push(`operador:${operador}`);
  if (id) claves.push(`operador:${String(id).trim().toLowerCase()}`);
  if (nombre) claves.push(`nombre:${nombre}`);
  if (!claves.length) claves.push(`id:${id}`);
  return claves;
}

const CAMPOS_CARD = ["nombre", "apellido", "email", "correo", "cedula", "documento", "telefono", "celular", "mensaje", "usuario", "fotoUrl"];

export function parcheCardSolicitud(data) {
  const out = { actualizadoEn: Timestamp.now() };
  for (const clave of CAMPOS_CARD) {
    const valor = data?.[clave];
    if (valor == null || !String(valor).trim()) continue;
    out[clave] = valor;
  }
  return out;
}

function solicitudAbierta(data) {
  if (String(data?.tipo || "") !== "acceso_desconocido") return false;
  const estado = String(data?.estado || "")
    .trim()
    .toLowerCase();
  return !estado || estado === "pendiente" || estado === "programada";
}

function ordenSolicitud(a, b) {
  const pa = String(a.data()?.estado || "").toLowerCase() === "programada" ? 0 : 1;
  const pb = String(b.data()?.estado || "").toLowerCase() === "programada" ? 0 : 1;
  if (pa !== pb) return pa - pb;
  return fechaAlertaMs(a.data() || {}) - fechaAlertaMs(b.data() || {}) || a.id.localeCompare(b.id);
}

function gruposSolicitud(docs) {
  const abiertas = docs.filter((d) => solicitudAbierta(d.data() || {})).sort(ordenSolicitud);
  const dueno = new Map();
  const grupos = new Map();
  for (const snap of abiertas) {
    const claves = clavesSolicitud(snap.data() || {}, snap.id);
    let grupo = "";
    for (const clave of claves) {
      if (dueno.has(clave)) {
        grupo = dueno.get(clave);
        break;
      }
    }
    if (!grupo) {
      grupo = snap.id;
      grupos.set(grupo, []);
    }
    grupos.get(grupo).push(snap);
    for (const clave of claves) dueno.set(clave, grupo);
  }
  return grupos;
}

/** La primera solicitud abierta de cada persona se queda. Las siguientes no se muestran. */
export function solicitudesVisibles(docs) {
  const quedar = new Set();
  for (const lista of gruposSolicitud(docs).values()) quedar.add(lista[0].id);
  return docs.filter((d) => !solicitudAbierta(d.data() || {}) || quedar.has(d.id));
}

export async function ignorarSolicitudesRepetidas(docs) {
  if (!auth.currentUser) return;
  for (const lista of gruposSolicitud(docs).values()) {
    if (lista.length < 2) continue;
    const keeper = lista[0];
    for (const snap of lista.slice(1)) {
      try {
        await updateDoc(keeper.ref, parcheCardSolicitud(snap.data() || {}));
        await deleteDoc(snap.ref);
      } catch (e) {
        console.warn("solicitud repetida:", e);
      }
    }
  }
}

function alertaYaRevisada(data, idDoc = "") {
  if (esAlertaLeida(data, idDoc)) return true;
  const estado = String(data?.estado || "")
    .trim()
    .toLowerCase();
  return estado === "aprobada" || estado === "rechazada" || estado === "rechazado" || estado === "denegada" || estado === "denegado";
}

function millisRevisada(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "number" && Number.isFinite(ts)) return ts;
  if (typeof ts === "object" && ts != null && "seconds" in ts) {
    const s = Number(ts.seconds);
    if (Number.isFinite(s)) return s * 1000;
  }
  return 0;
}

export function selloAlertaRevisada(extra = {}) {
  return { leida: true, revisadaEn: Timestamp.now(), ...extra };
}

export async function depurarAlertasRevisadas(docs) {
  if (!auth.currentUser) return;
  const ahora = Date.now();
  const vivas = new Set();
  for (const snap of docs) {
    const data = snap.data() || {};
    if (esCorreo(data) || !alertaYaRevisada(data)) continue;
    vivas.add(snap.id);
    const desde = millisRevisada(data.revisadaEn);
    if (!desde) {
      if (sellandoRevision.has(snap.id)) continue;
      sellandoRevision.add(snap.id);
      try {
        await updateDoc(doc(db, COLECCION_ALERTAS, snap.id), selloAlertaRevisada());
      } catch (e) {
        console.warn("revisadaEn:", e);
      } finally {
        sellandoRevision.delete(snap.id);
      }
      continue;
    }
    const falta = VIDA_ALERTA_REVISADA_MS - (ahora - desde);
    if (falta <= 0) {
      const pendiente = avisosBorradoAlerta.get(snap.id);
      if (pendiente) {
        clearTimeout(pendiente);
        avisosBorradoAlerta.delete(snap.id);
      }
      try {
        await deleteDoc(doc(db, COLECCION_ALERTAS, snap.id));
      } catch (e) {
        console.warn("alerta revisada:", e);
      }
      continue;
    }
    if (!avisosBorradoAlerta.has(snap.id)) {
      const timer = setTimeout(() => {
        avisosBorradoAlerta.delete(snap.id);
        void deleteDoc(doc(db, COLECCION_ALERTAS, snap.id)).catch((e) => console.warn("alerta revisada:", e));
      }, falta);
      avisosBorradoAlerta.set(snap.id, timer);
    }
  }
  for (const [id, timer] of avisosBorradoAlerta) {
    if (vivas.has(id)) continue;
    clearTimeout(timer);
    avisosBorradoAlerta.delete(id);
  }
}

/** @param {Record<string, unknown>} data */
function tituloAlerta(data) {
  const d = data || {};
  const t = String(d.titulo ?? d.title ?? d.asunto ?? d.tipo ?? "").trim();
  return t || "Alerta";
}

/** @param {Record<string, unknown>} data */
function textoAlerta(data) {
  const d = data || {};
  const tx = String(
    d.mensaje ??
      d.message ??
      d.texto ??
      d.text ??
      d.contenido ??
      d.cuerpo ??
      d.body ??
      d.msg ??
      d.nota ??
      d.comentario ??
      d.descripcion ??
      d.detalle ??
      d.observacion ??
      ""
  ).trim();
  return tx || "(sin texto de mensaje)";
}

function setTexto(el, s) {
  if (!el) return;
  el.textContent = s;
}

/** Texto corto para tarjetas compactas */
function truncarTextoUi(s, max) {
  const t = String(s ?? "").trim();
  if (t.length <= max) return t;
  return t.slice(0, Math.max(0, max - 1)) + "…";
}

function contarAvisosSinLeer() {
  return avisosActuales().filter((snap) => !esAlertaLeida(snap.data() || {}, snap.id)).length;
}

function grupoChatSinLeer(grupo) {
  if (!grupo) return false;
  if (grupo.raiz) return chatNoLeidoParaMi(grupo.raiz.data() || {}, grupo.raiz.id);
  return (grupo.snaps || []).some((snap) => {
    const d = snap.data() || {};
    return esConversacionRaiz(d) ? chatNoLeidoParaMi(d, snap.id) : !esAlertaLeida(d, snap.id);
  });
}

function contarMensajesSinLeerGrupo(grupo) {
  if (!grupoChatSinLeer(grupo)) return 0;
  const ajenos = (grupo.mensajes || []).filter((m) => m && !m.propia).length;
  return Math.max(1, Math.min(99, ajenos || 1));
}

function contarChatsSinLeer() {
  return gruposChat(docsCorreoActuales()).filter((g) => grupoChatSinLeer(g)).length;
}

function pintarBurbujaCuentaChats(el, n, titulo = "") {
  if (!el) return;
  const num = Number(n) || 0;
  if (num > 0) {
    el.hidden = false;
    el.textContent = num > 99 ? "99+" : String(num);
    el.title = titulo || `${num} sin leer`;
    el.classList.add("is-alerta");
  } else {
    el.hidden = true;
    el.textContent = "";
    el.title = "";
    el.classList.remove("is-alerta");
  }
}

function actualizarBadgeVentanaChatsApp() {
  if (!chatAppActiva()) return;
  const n = contarChatsSinLeer();
  pintarBurbujaCuentaChats($("repdimar-chats-principal-cuenta"), n, n === 1 ? "1 chat con mensajes nuevos" : `${n} chats con mensajes nuevos`);
  try {
    chatAppWin.document.title = n > 0 ? `REPDIMAR Chats (${n > 99 ? "99+" : n})` : "REPDIMAR Chats";
  } catch {
    /* ignore */
  }
}

/** Burbuja nav: solo avisos no leídos para esta sesión (leidaPor). */
function actualizarBadgeAlertas(_docs) {
  const badgeNav = document.getElementById("repdimar-nav-alertas-badge");
  const n = contarAvisosSinLeer();
  if (badgeNav) {
  if (n > 0) {
    badgeNav.hidden = false;
    badgeNav.textContent = n > 99 ? "99+" : String(n);
    badgeNav.title = `${n} sin leer`;
  } else {
    badgeNav.hidden = true;
    badgeNav.textContent = "0";
    badgeNav.title = "";
  }
  }
  actualizarBadgeVentanaChatsApp();
}

function posicionarAlertasPopoverJuntoNavbar() {
  const pop = $("usuarios-alertas-popover");
  const anchor = document.getElementById("repdimar-nav-alertas-btn");
  if (!pop || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const ancho = Math.min(340, window.innerWidth - 16);
  let left = rect.right - ancho;
  if (left < 8) left = 8;
  if (left + ancho > window.innerWidth - 8) left = Math.max(8, window.innerWidth - ancho - 8);
  let top = rect.bottom + 6;
  pop.style.width = `${ancho}px`;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  const ph = pop.offsetHeight || 360;
  if (top + ph > window.innerHeight - 8) {
    top = Math.max(8, rect.top - ph - 6);
    pop.style.top = `${top}px`;
  }
}

export function cerrarTelefonoChat(limpiarId = true) {
  const el = $("repdimar-chat-phone");
  if (el && typeof el.__chatDragCleanup === "function") el.__chatDragCleanup();
  el?.remove();
  firmaChatPintada = "";
  chatPhoneMin = false;
  if (limpiarId) {
    chatAbiertoId = "";
    chatEmojiAbierto = false;
  }
  if (chatAppActiva()) {
    mostrarListaEnAppChats();
    // Volver a lista completa (maximizada) al cerrar la conversación.
    setChatsPrincipalMin(false);
    aplicarMinimizadoVentanaPrincipalChats();
  }
}

function aplicarMinimizadoTelefonoChat() {
  // Minimizar conversación = volver a la barra inicial de Chats (no dejar mini-conversación).
  if (chatPhoneMin) {
    chatPhoneMin = false;
    volverPantallaInicialChatsMinimizada();
    minimizarVentanaPrincipalChats();
    return;
  }
  const phone = $("repdimar-chat-phone");
  if (!phone) return;
  phone.classList.remove("is-min");
  const principal = $("repdimar-chats-principal");
  if (chatAppActiva() && principal) principal.hidden = true;
  try {
    chatAppWin.document.title = phone.getAttribute("aria-label") || "Chat";
    chatAppWin.focus();
  } catch {
    /* ignore */
  }
}

/** @param {boolean} abierto */
function setAlertasPanelAbierto(abierto) {
  const pop = $("usuarios-alertas-popover");
  const navBtn = document.getElementById("repdimar-nav-alertas-btn");
  if (pop) {
    pop.classList.toggle("is-open", abierto);
    pop.setAttribute("aria-hidden", abierto ? "false" : "true");
  }
  if (navBtn) {
    navBtn.setAttribute("aria-expanded", abierto ? "true" : "false");
  }
  if (abierto) {
    requestAnimationFrame(() => posicionarAlertasPopoverJuntoNavbar());
  }
}

function cerrarUiAlertasAbiertas() {
  setAlertasPanelAbierto(false);
  cerrarDialogoDetalleAlerta();
}

const TIPOS_CHAT = new Set([
  "mail",
  "correo",
  "email",
  "chat",
  "mensaje",
  "mensajes",
  "conversacion",
  "conversación",
  "interno",
  "chat_interno",
  "mensaje_interno",
]);

function valoresLista(valor) {
  if (Array.isArray(valor)) return valor;
  if (!valor || typeof valor !== "object") return [];
  if (typeof valor.toMillis === "function") return [];
  if ("seconds" in valor && "nanoseconds" in valor) return [];
  return Object.values(valor);
}

function tipoDocumento(data) {
  return String(data?.tipo || data?.canal || data?.clase || data?.categoria || data?.kind || "")
    .trim()
    .toLowerCase();
}

function pareceMensaje(m) {
  if (typeof m === "string") return m.trim().length > 0;
  if (!m || typeof m !== "object") return false;
  return Boolean(
    textoMensaje(m) ||
      m.medio ||
      m.archivo ||
      m.adjunto ||
      m.url ||
      m.foto ||
      m.imagen
  );
}

function listasMensajeEnData(data) {
  const d = data || {};
  const out = [];
  for (const campo of ["hilo", "mensajes", "chatMensajes", "conversacion", "historial", "thread", "msgs"]) {
    const lista = valoresLista(d[campo]);
    if (lista.some(pareceMensaje)) out.push(...lista);
  }
  for (const [clave, valor] of Object.entries(d)) {
    if (/fecha|estado|sede|tipo|titulo|leida|autor|email|correo|nombre|meta|opcion/i.test(clave)) continue;
    const lista = valoresLista(valor);
    const objetos = lista.filter((item) => item && typeof item === "object" && pareceMensaje(item));
    if (objetos.length >= 1 && objetos.length >= Math.ceil(lista.length * 0.5)) {
      out.push(...lista);
    }
  }
  return out;
}

function esCorreo(data, ruta = "") {
  const tipo = tipoDocumento(data);
  const clase = String(data?.clase || "").trim().toLowerCase();
  if (tipo === "acceso_desconocido" || tipo === "notificacion" || clase === "notificacion") return false;
  if (tipo === "conversacion" || clase === "conversacion") return true;
  if (tipo === "mensaje" || clase === "mensaje" || data?.correoId) return true;
  if (TIPOS_CHAT.has(tipo)) return true;
  if (data?.conversacion === true || data?.esChat === true || data?.chat === true || data?.esCorreo === true) {
    return true;
  }
  return false;
}

function esConversacionRaiz(data) {
  const tipo = tipoDocumento(data);
  const clase = String(data?.clase || "").trim().toLowerCase();
  return tipo === "conversacion" || clase === "conversacion";
}

function esMensajeChat(data) {
  const tipo = tipoDocumento(data);
  const clase = String(data?.clase || "").trim().toLowerCase();
  return tipo === "mensaje" || clase === "mensaje" || Boolean(idCorreoPadre(data));
}

function esNotificacionChat(data) {
  const tipo = tipoDocumento(data);
  const clase = String(data?.clase || "").trim().toLowerCase();
  return tipo === "notificacion" || clase === "notificacion";
}

function esRespuestaChat(data) {
  return esMensajeChat(data) && Boolean(idCorreoPadre(data));
}

function idCorreoPadre(data) {
  return String(data?.correoId || data?.correo_id || data?.parentId || "").trim();
}

function nombreDesdeOperador(data) {
  const ids = [
    data?.operadorId,
    data?.operatorId,
    data?.idOperario,
    data?.documentoOperador,
    data?.uid,
    data?.userId,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);
  for (const id of ids) {
    const op = operadoresChat.get(id) || operadoresChat.get(id.toLowerCase());
    if (op?.nombre) return op.nombre;
  }
  const correo = String(data?.email || data?.correo || "").trim().toLowerCase();
  if (correo) {
    for (const op of operadoresChat.values()) {
      if (op.email && op.email === correo) return op.nombre || op.email;
    }
  }
  return "";
}

function nombreSede(data) {
  const crudo =
    data?.sedeNombre ||
    data?.nombreSede ||
    data?.sede ||
    data?.punto ||
    data?.puntoNombre ||
    data?.nombrePunto ||
    data?.destino ||
    data?.sedeId ||
    data?.paraNombre ||
    "";
  if (typeof crudo === "object" && crudo) {
    return String(crudo.nombre || crudo.name || crudo.id || "").trim() || "Sede sin nombre";
  }
  return String(crudo || "").trim() || "Sede sin nombre";
}

function etiquetaEstado(valor) {
  const clave = String(valor || "")
    .trim()
    .toLowerCase();
  const fijo = ESTADOS_GENERALES.find(([id]) => id === clave);
  if (fijo) return fijo[1];
  const texto = String(valor || "").trim();
  return texto || "Sin estado";
}

function opcionesEstado(data) {
  const raw = data?.estados || data?.opcionesEstado || data?.estadosDisponibles;
  if (!Array.isArray(raw) || !raw.length) return ESTADOS_GENERALES;
  const lista = raw
    .map((item) => {
      if (typeof item === "string") {
        const id = item.trim();
        return id ? [id, etiquetaEstado(id)] : null;
      }
      if (!item || typeof item !== "object") return null;
      const id = String(item.id || item.clave || item.valor || "").trim();
      const nombre = String(item.nombre || item.etiqueta || etiquetaEstado(id)).trim();
      return id ? [id, nombre || etiquetaEstado(id)] : null;
    })
    .filter(Boolean);
  return lista.length ? lista : ESTADOS_GENERALES;
}

function tipoMedioDesdeTexto(valor, mime = "", url = "", nombre = "") {
  const t = String(valor || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (["imagen", "image", "foto", "photo", "picture", "img"].includes(t)) return "imagen";
  if (["video", "movie", "clip"].includes(t)) return "video";
  if (["audio", "voice", "voz", "sonido"].includes(t)) return "audio";
  if (["archivo", "file", "documento", "document", "pdf"].includes(t)) return "archivo";
  const mimeN = String(mime || "").toLowerCase();
  if (mimeN.startsWith("image/")) return "imagen";
  if (mimeN.startsWith("video/")) return "video";
  if (mimeN.startsWith("audio/")) return "audio";
  const ref = `${String(nombre || "")} ${String(url || "")}`.toLowerCase();
  if (/\.(jpe?g|png|gif|webp|bmp|svg|heic|heif)(\?|#|$)/i.test(ref) || /\/image\/upload\//i.test(ref)) return "imagen";
  if (/\.(mp4|webm|mov|mkv|avi|m4v)(\?|#|$)/i.test(ref) || /\/video\/upload\//i.test(ref)) return "video";
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?|#|$)/i.test(ref)) return "audio";
  // Cloudinary/Firebase suelen servir fotos sin extensión clara.
  if (/res\.cloudinary\.com\/[^/]+\/image\//i.test(ref)) return "imagen";
  if (/firebasestorage\.googleapis\.com/i.test(ref) && /\/o\/.*(%2f|\/).*(perfil|foto|image|img|chat)/i.test(ref)) {
    return "imagen";
  }
  return "archivo";
}

function medioMensaje(m) {
  if (!m || typeof m !== "object") return null;
  const raw = m.medio || m.archivo || m.adjunto || m.multimedia || m.media || m.attachment || null;
  let url = "";
  let mime = "";
  let nombre = "";
  let tipoHint = "";

  if (typeof raw === "string") {
    url = raw.trim();
  } else if (raw && typeof raw === "object") {
    url = String(
      raw.url ||
        raw.secure_url ||
        raw.downloadURL ||
        raw.uri ||
        raw.href ||
        raw.path ||
        raw.src ||
        raw.ruta ||
        raw.storagePath ||
        ""
    ).trim();
    mime = String(raw.mime || raw.contentType || raw.tipoMime || "").trim();
    nombre = String(raw.nombre || raw.filename || raw.original_filename || raw.name || "").trim();
    tipoHint = String(raw.tipo || raw.tipoMedio || raw.kind || raw.resource_type || "").trim();
  }

  if (!url) {
    url = String(
      m.url ||
        m.secure_url ||
        m.downloadURL ||
        m.mediaUrl ||
        m.multimediaUrl ||
        m.archivoUrl ||
        m.adjuntoUrl ||
        m.fotoUrl ||
        m.imagenUrl ||
        m.urlImagen ||
        m.urlFoto ||
        m.foto ||
        m.imagen ||
        m.src ||
        m.uri ||
        m.ruta ||
        m.storagePath ||
        ""
    ).trim();
  }
  if (!mime) mime = String(m.mime || m.contentType || m.tipoMime || "").trim();
  if (!nombre) nombre = String(m.nombreArchivo || m.nombre || m.filename || m.name || "").trim();
  if (!tipoHint) tipoHint = String(m.tipoMedio || m.mediaType || m.resource_type || "").trim();
  // No usar el tipo del documento (mensaje/conversacion) como tipo de medio.
  if (!tipoHint) {
    const tDoc = String(m.tipo || "").trim();
    if (!/^(mensaje|conversacion|notificacion|mail|chat|correo)$/i.test(tDoc)) tipoHint = tDoc;
  }

  // Aceptar URLs de Cloudinary/Storage y también data/blob para fallback local.
  if (!/^(https?:\/\/|data:|blob:|gs:\/\/)/i.test(url)) return null;
  const tipo = tipoMedioDesdeTexto(tipoHint, mime, url, nombre) || "archivo";
  return {
    url,
    tipo,
    nombre: (nombre || "archivo").slice(0, 120),
    mime,
  };
}

function textoMensaje(m) {
  if (typeof m === "string") return m.trim();
  return String(m?.texto || m?.mensaje || m?.contenido || m?.cuerpo || m?.body || m?.text || m?.msg || m?.nota || "").trim();
}

function normalizarMensaje(m, sedeFallback) {
  if (typeof m === "string") {
    const texto = m.trim();
    return texto
      ? { texto, autor: sedeFallback || "Sede", en: 0, propia: false, medio: null }
      : null;
  }
  if (!m || typeof m !== "object") return null;
  const quien = String(m.autor || m.de || m.remitente || m.origen || m.usuario || m.sede || "").trim();
  const rol = String(m.de || m.rol || m.autor || "").trim().toLowerCase();
  const medio =
    medioMensaje(m) ||
    medioMensaje({
      url:
        m.foto ||
        m.imagen ||
        m.archivoUrl ||
        m.adjuntoUrl ||
        m.mediaUrl ||
        m.multimediaUrl ||
        m.secure_url ||
        m.downloadURL ||
        m.src,
      mime: m.mime || m.contentType,
      nombre: m.nombre || m.nombreArchivo || m.filename || m.name,
      tipoMedio: m.tipoMedio || m.tipo || m.mediaType,
    });
  const texto = textoMensaje(m);
  if (!texto && !medio) return null;
  return {
    texto,
    autor: quien || sedeFallback || "Sede",
    en: fechaAlertaMs(m),
    propia: rol === "gestor" || rol === "admin" || rol === "administrador",
    medio,
  };
}

function mensajesCorreo(data, id) {
  const sede = nombreSede(data);
  const fuente = listasMensajeEnData(data);
  if (id && subhilos.has(id)) fuente.push(...subhilos.get(id));
  return fuente
    .map((m) => normalizarMensaje(m, sede))
    .filter(Boolean)
    .sort((a, b) => (a.en || 0) - (b.en || 0));
}

function esNombreGestorChat(nombre) {
  const n = normalizarParticipanteChat(nombre);
  return !n || n === "gestor" || n.startsWith("gestor ") || n === "admin" || n === "administrador" || n === "sistema";
}

/** Identidad del usuario logueado (para no mostrar su propio nombre en la lista). */
function yoDelChat() {
  const ids = new Set();
  const nombres = new Set();
  const u = auth.currentUser;
  if (u?.uid) ids.add(String(u.uid).trim().toLowerCase());
  if (u?.email) {
    const email = String(u.email).trim().toLowerCase();
    ids.add(email);
    nombres.add(email);
    const opEmail = operadoresChat.get(email);
    if (opEmail?.id) ids.add(String(opEmail.id).toLowerCase());
    if (opEmail?.nombre) nombres.add(normalizarParticipanteChat(opEmail.nombre));
  }
  if (u?.displayName) nombres.add(normalizarParticipanteChat(u.displayName));
  try {
    const idFicha =
      sessionStorage.getItem("repdimar-usuarios-operario-id") ||
      localStorage.getItem("repdimar-usuarios-operario-id") ||
      "";
    if (idFicha) {
      ids.add(String(idFicha).trim().toLowerCase());
      const op = operadoresChat.get(idFicha) || operadoresChat.get(idFicha.toLowerCase());
      if (op?.nombre) nombres.add(normalizarParticipanteChat(op.nombre));
      if (op?.email) nombres.add(normalizarParticipanteChat(op.email));
    }
  } catch {
    /* ignore */
  }
  const nombreUi = document.getElementById("repdimar-usuario-nombre")?.textContent || "";
  if (nombreUi.trim()) nombres.add(normalizarParticipanteChat(nombreUi));
  nombres.add("gestor");
  nombres.add("admin");
  nombres.add("administrador");
  nombres.add("sistema");
  return { ids, nombres };
}

function esYoDelChat(id, nombre, yo = yoDelChat()) {
  const idPlano = String(id || "").trim().toLowerCase();
  if (idPlano && yo.ids.has(idPlano)) return true;
  const nom = normalizarParticipanteChat(nombre);
  if (nom && yo.nombres.has(nom)) return true;
  if (esNombreGestorChat(nombre)) return true;
  if (idPlano) {
    const op = operadoresChat.get(idPlano) || operadoresChat.get(String(id || "").trim());
    if (op) {
      if (yo.ids.has(String(op.id).toLowerCase())) return true;
      if (op.email && yo.ids.has(op.email)) return true;
      if (op.nombre && yo.nombres.has(normalizarParticipanteChat(op.nombre))) return true;
    }
  }
  return false;
}

/** Sesión real (sin tratar “gestor/admin” genérico como yo). */
function sesionChatEstricta() {
  const yo = yoDelChat();
  const nombres = new Set(
    [...yo.nombres].filter((n) => n && n !== "gestor" && n !== "admin" && n !== "administrador" && n !== "sistema")
  );
  return { ids: yo.ids, nombres };
}

function coincideIdSesion(valor, sesion) {
  const s = String(valor || "").trim().toLowerCase();
  if (!s) return false;
  if (sesion.ids.has(s)) return true;
  const op = operadoresChat.get(s) || operadoresChat.get(String(valor || "").trim());
  if (!op) return false;
  if (sesion.ids.has(String(op.id).toLowerCase())) return true;
  if (op.email && sesion.ids.has(op.email)) return true;
  return false;
}

function coincideNombreSesion(valor, sesion) {
  const nom = normalizarParticipanteChat(valor);
  if (!nom || esNombreGestorChat(valor)) return false;
  return sesion.nombres.has(nom);
}

/**
 * Protocolo Repdiapp visibleParaMi (chats):
 * con paraId/paraDocumento → solo destinatario o remitente.
 */
function chatVisibleParaMi(data) {
  const d = data || {};
  if (esNotificacionChat(d)) return false;
  const sesion = sesionChatEstricta();
  if (!sesion.ids.size && !sesion.nombres.size) return false;

  const soyRemitente =
    coincideIdSesion(d.deId || d.deUid, sesion) ||
    coincideIdSesion(d.deDocumento, sesion) ||
    coincideNombreSesion(d.deNombre, sesion);
  const soyDestinatario =
    coincideIdSesion(d.paraId || d.paraUid, sesion) ||
    coincideIdSesion(d.paraDocumento, sesion) ||
    coincideNombreSesion(d.paraNombre, sesion);

  const tieneDestino = Boolean(
    String(d.paraId || d.paraUid || d.paraDocumento || "").trim() || String(d.paraNombre || "").trim()
  );
  if (tieneDestino) return soyRemitente || soyDestinatario;

  // Sin destinatario explícito: solo si yo figuro como remitente.
  return soyRemitente;
}

function grupoChatVisibleParaMi(grupo) {
  const dataRaiz = grupo?.raiz?.data?.() || {};
  if (grupo?.raiz && chatVisibleParaMi(dataRaiz)) return true;
  for (const snap of grupo?.snaps || []) {
    const data = snap.data?.() || {};
    if (esNotificacionChat(data)) continue;
    if (chatVisibleParaMi(data)) return true;
  }
  return false;
}

/** Datos del usuario logueado para enviar mensajes como él (no como "Gestor"). */
function identidadRemitenteChat() {
  const u = auth.currentUser;
  let idFicha = "";
  try {
    idFicha =
      sessionStorage.getItem("repdimar-usuarios-operario-id") ||
      localStorage.getItem("repdimar-usuarios-operario-id") ||
      "";
  } catch {
    idFicha = "";
  }
  const nombreUi = String(document.getElementById("repdimar-usuario-nombre")?.textContent || "").trim();
  const op =
    (idFicha && (operadoresChat.get(idFicha) || operadoresChat.get(idFicha.toLowerCase()))) ||
    (u?.email && operadoresChat.get(String(u.email).trim().toLowerCase())) ||
    (u?.uid && (operadoresChat.get(u.uid) || operadoresChat.get(String(u.uid).toLowerCase()))) ||
    null;

  const nombre = String(
    op?.nombre ||
      nombreUi ||
      u?.displayName ||
      (u?.email ? String(u.email).split("@")[0] : "") ||
      "Usuario"
  )
    .trim()
    .replace(/\s+/g, " ");
  const id = String(op?.id || idFicha || u?.uid || "").trim();
  const email = String(op?.email || u?.email || "")
    .trim()
    .toLowerCase();
  return {
    id,
    documento: id,
    nombre: nombre || "Usuario",
    email,
    de: "gestor",
    rol: "gestor",
  };
}

function urlFotoVisibleChat(valor) {
  if (!valor) return "";
  if (typeof valor === "object") {
    return urlFotoVisibleChat(valor.url || valor.src || valor.downloadURL || valor.href || "");
  }
  const texto = String(valor).trim();
  if (!texto || texto === "null" || texto === "undefined") return "";
  if (/^data:image\//i.test(texto)) return texto.replace(/\s+/g, "");
  if (/^(https?:|blob:)/i.test(texto)) return texto;
  return "";
}

function urlFotoDesdeDataOperador(data) {
  const d = data || {};
  const preferidas = [
    d.fotoUrl,
    d.fotoURL,
    d.photoURL,
    d.photoUrl,
    d.urlFoto,
    d.url_foto,
    d.avatar,
    d.foto,
    d.imagen,
    d.imagenUrl,
  ];
  for (const v of preferidas) {
    const visible = urlFotoVisibleChat(v);
    if (visible) return visible;
  }
  for (const clave of ["perfil", "usuario", "profile", "datos", "operario", "contacto"]) {
    const sub = d[clave];
    if (!sub || typeof sub !== "object") continue;
    for (const v of [sub.fotoUrl, sub.fotoURL, sub.photoURL, sub.urlFoto, sub.foto, sub.avatar]) {
      const visible = urlFotoVisibleChat(v);
      if (visible) return visible;
    }
  }
  return "";
}

async function resolverFotoOperadorChat(id, fotoUrlPreferida = "") {
  const idPlano = String(id || "").trim();
  const preferida = urlFotoVisibleChat(fotoUrlPreferida);
  if (preferida) {
    if (idPlano) fotosOperadorChat.set(idPlano, preferida);
    return preferida;
  }
  if (idPlano && fotosOperadorChat.has(idPlano)) return fotosOperadorChat.get(idPlano) || "";
  const op = idPlano
    ? operadoresChat.get(idPlano) || operadoresChat.get(idPlano.toLowerCase()) || null
    : null;
  const desdeOp = urlFotoVisibleChat(op?.fotoUrl) || urlFotoDesdeDataOperador(op?.data);
  if (desdeOp) {
    if (idPlano) fotosOperadorChat.set(idPlano, desdeOp);
    return desdeOp;
  }
  if (!idPlano) return "";
  try {
    const url = await getDownloadURL(storageRef(storage, `operators/${idPlano}/perfil.jpg`));
    fotosOperadorChat.set(idPlano, url);
    if (op) op.fotoUrl = url;
    return url;
  } catch {
    return "";
  }
}

function nombreCompletoOperadorChat(data, id = "") {
  const d = data || {};
  const pick = (obj, keys) => {
    if (!obj || typeof obj !== "object") return "";
    for (const k of keys) {
      const v = String(obj[k] ?? "").trim();
      if (v) return v;
    }
    return "";
  };
  let nombre = pick(d, ["nombre", "Nombre", "nombres", "primerNombre"]);
  let apellido = pick(d, ["apellido", "Apellido", "apellidos", "primerApellido"]);
  if (!nombre || !apellido) {
    for (const key of ["perfil", "usuario", "personal", "operario", "datos", "contacto", "operator"]) {
      const sub = d[key];
      if (!sub || typeof sub !== "object" || Array.isArray(sub)) continue;
      if (!nombre) nombre = pick(sub, ["nombre", "Nombre", "nombres", "primerNombre"]);
      if (!apellido) apellido = pick(sub, ["apellido", "Apellido", "apellidos", "primerApellido"]);
      if (nombre && apellido) break;
    }
  }
  const armado = [nombre, apellido].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (armado) return armado;
  return String(d.nombreCompleto || d.displayName || d.usuario || d.email || d.correo || id || "")
    .trim()
    .replace(/\s+/g, " ");
}

function registrarOperadorChat(fila) {
  if (!fila?.id) return;
  operadoresChat.set(fila.id, fila);
  operadoresChat.set(String(fila.id).toLowerCase(), fila);
  if (fila.email) operadoresChat.set(String(fila.email).toLowerCase(), fila);
}

function msDeCampoFechaChat(valor) {
  if (valor == null || valor === "") return 0;
  if (typeof valor.toMillis === "function") {
    try {
      return Number(valor.toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  if (typeof valor.seconds === "number") return Number(valor.seconds) * 1000;
  if (valor instanceof Date) return valor.getTime();
  const n = Number(valor);
  if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
  const t = Date.parse(String(valor));
  return Number.isFinite(t) ? t : 0;
}

function idSesionOperadorChat() {
  try {
    return (
      sessionStorage.getItem("repdimar-usuarios-operario-id") ||
      localStorage.getItem("repdimar-usuarios-operario-id") ||
      ""
    );
  } catch {
    return "";
  }
}

function normalizarEstadoPresenciaTexto(valor) {
  return String(valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "");
}

/**
 * @returns {"online"|"ocupado"|"offline"}
 */
function estadoPresenciaOperadorChat(data, id = "") {
  const d = data || {};
  const estadoCuenta = normalizarEstadoPresenciaTexto(d.estado);
  if (estadoCuenta === "bloqueado" || estadoCuenta === "inactivo") return "offline";

  // Protocolo de presencia: enLinea + timestamp reciente (ultimaPresencia; fallback fechaUltimaActividad).
  const marcaEnLinea = d.enLinea;
  if (!(marcaEnLinea === true || marcaEnLinea === 1 || marcaEnLinea === "1" || marcaEnLinea === "true")) {
    return "offline";
  }
  const ultimaPresenciaMs = Math.max(msDeCampoFechaChat(d.ultimaPresencia), msDeCampoFechaChat(d.fechaUltimaActividad));
  if (!Number.isFinite(ultimaPresenciaMs) || ultimaPresenciaMs <= 0) return "offline";
  const deltaMs = Date.now() - ultimaPresenciaMs;
  if (deltaMs >= -PRESENCIA_CHAT_FUTURO_MS && deltaMs <= PRESENCIA_CHAT_RECIENTE_MS) return "online";
  return "offline";
}

function esOperadorOnlineChat(data, id = "") {
  return estadoPresenciaOperadorChat(data, id) === "online";
}

function etiquetaPresenciaChat(estado) {
  if (estado === "online") return "Online";
  if (estado === "ocupado") return "Ocupado";
  return "Offline";
}

function colorPresenciaChat(estado) {
  if (estado === "online") return "#22c55e";
  if (estado === "ocupado") return "#f59e0b";
  return "#ef4444";
}

function estilosSombraAuraChat(color) {
  return `0 0 0 2px ${color}, 0 0 8px 2px ${color}88, 0 0 14px 4px ${color}44`;
}

function estilosCapaAuraChat(color) {
  return [
    "position:absolute",
    "inset:-6px",
    "border-radius:50%",
    `background:${color}`,
    "filter:blur(7px)",
    "opacity:0.62",
    "z-index:0",
    "pointer-events:none",
  ].join(";");
}

function aplicarAuraPresenciaChat(el, presencia) {
  if (!(el instanceof HTMLElement)) return;
  let estado = "offline";
  if (presencia === true || presencia === "online") estado = "online";
  else if (presencia === "ocupado") estado = "ocupado";
  else if (presencia === false || presencia === "offline") estado = "offline";

  el.classList.toggle("is-online", estado === "online");
  el.classList.toggle("is-offline", estado === "offline");
  el.classList.toggle("is-ocupado", estado === "ocupado");
  el.setAttribute("data-presencia", estado);
  el.title = etiquetaPresenciaChat(estado);
  el.style.position = "relative";
  el.style.overflow = "visible";

  const color = colorPresenciaChat(estado);
  el.style.boxShadow = estilosSombraAuraChat(color);

  let aura = null;
  for (const hijo of el.children) {
    if (hijo.classList?.contains("chat-contacto-aura") || hijo.classList?.contains("chat-avatar-aura")) {
      aura = hijo;
      break;
    }
  }
  if (!aura) {
    aura = elChat("span", el);
    aura.className = "chat-avatar-aura";
    aura.setAttribute("aria-hidden", "true");
    el.insertBefore(aura, el.firstChild);
  }
  aura.style.cssText = estilosCapaAuraChat(color);

  // Quitar indicador circular si quedó de versiones anteriores.
  for (const hijo of [...el.children]) {
    if (hijo.classList?.contains("chat-presencia-punto")) hijo.remove();
  }
}

function presenciaDeContactoChat(contacto) {
  if (!contacto) return "offline";
  if (contacto.presencia === "online" || contacto.presencia === "ocupado" || contacto.presencia === "offline") {
    return contacto.presencia;
  }
  if (typeof contacto.online === "boolean") return contacto.online ? "online" : "offline";
  const op = operadorPorIdONombre(contacto.id, contacto.nombre);
  if (op) {
    if (op.presencia) return op.presencia;
    return estadoPresenciaOperadorChat(op.data, op.id);
  }
  return estadoPresenciaOperadorChat(contacto.data || {}, contacto.id);
}

async function hidratarOperadorChat(id, raw) {
  let data = raw || {};
  try {
    data = await abrirCampos(data);
  } catch (e) {
    console.warn("abrirCampos operador chat:", id, e);
  }
  const nombre = nombreCompletoOperadorChat(data, id);
  const email = String(data.email || data.correo || "")
    .trim()
    .toLowerCase();
  const fotoUrl = urlFotoDesdeDataOperador(data);
  const fila = {
    id: String(id),
    nombre: nombre || String(id),
    email,
    fotoUrl,
    cedula: textoCampoOperadorChat(data, ["cedula", "documento", "dni"]),
    telefono: textoCampoOperadorChat(data, ["telefono", "celular", "movil"]),
    rol: textoCampoOperadorChat(data, ["rol", "role", "perfil", "tipo"]),
    presencia: estadoPresenciaOperadorChat(data, id),
    online: estadoPresenciaOperadorChat(data, id) === "online",
    data,
  };
  if (fotoUrl) fotosOperadorChat.set(fila.id, fotoUrl);
  return fila;
}

function aplicarListaOperadoresChat(filas) {
  operadoresChat.clear();
  listaOperadoresChat = [];
  const vistos = new Set();
  for (const fila of filas) {
    const id = String(fila?.id || "").trim();
    if (!id || vistos.has(id.toLowerCase())) continue;
    vistos.add(id.toLowerCase());
    listaOperadoresChat.push(fila);
    registrarOperadorChat(fila);
  }
  listaOperadoresChat.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}

function operadorPorIdONombre(id, nombre) {
  const idPlano = String(id || "").trim();
  if (idPlano) {
    const porId = operadoresChat.get(idPlano) || operadoresChat.get(idPlano.toLowerCase());
    if (porId) return porId;
  }
  const meta = normalizarParticipanteChat(nombre);
  if (!meta) return null;
  for (const op of operadoresChat.values()) {
    if (normalizarParticipanteChat(op.nombre) === meta) return op;
  }
  return null;
}

/** Solo con quién chateas (el otro), nunca tu propio nombre. */
function contactoDelChat(grupo) {
  const data =
    grupo?.raiz?.data?.() ||
    grupo?.snaps?.find((s) => esConversacionRaiz(s.data() || {}))?.data?.() ||
    grupo?.snaps?.[0]?.data?.() ||
    {};
  const de = String(data.deNombre || "").trim();
  const para = String(data.paraNombre || "").trim();
  const deId = String(data.deId || data.deUid || "").trim();
  const paraId = String(data.paraId || data.paraUid || "").trim();
  const yo = yoDelChat();
  const deSoyYo = esYoDelChat(deId, de, yo);
  const paraSoyYo = esYoDelChat(paraId, para, yo);

  let nombre = "";
  let id = "";
  if (de && para) {
    if (deSoyYo && !paraSoyYo) {
      nombre = para;
      id = paraId;
    } else if (paraSoyYo && !deSoyYo) {
      nombre = de;
      id = deId;
    } else if (deSoyYo && paraSoyYo) {
      nombre = para !== de ? para : de;
      id = paraId || deId;
    } else {
      // Ninguno parece "yo": preferir el que no esté en operators como sede/punto,
      // o el lado `para` (destino habitual del gestor).
      const opDe = operadorPorIdONombre(deId, de);
      const opPara = operadorPorIdONombre(paraId, para);
      if (opPara && !esYoDelChat(opPara.id, opPara.nombre, yo)) {
        nombre = opPara.nombre;
        id = opPara.id;
      } else if (opDe && !esYoDelChat(opDe.id, opDe.nombre, yo)) {
        nombre = opDe.nombre;
        id = opDe.id;
      } else {
        nombre = para || de;
        id = paraId || deId;
      }
    }
  } else {
    if (de && !deSoyYo) {
      nombre = de;
      id = deId;
    } else if (para && !paraSoyYo) {
      nombre = para;
      id = paraId;
    } else {
      nombre = nombreDesdeOperador(data) || nombreSede(data);
      id = deId || paraId;
      if (esYoDelChat(id, nombre, yo) || nombre === "Sede sin nombre") {
        nombre = para || de || "Chat";
        id = paraId || deId;
      }
    }
  }

  // Último filtro: si aún quedó "yo", forzar el otro lado.
  if (esYoDelChat(id, nombre, yo)) {
    if (de && para) {
      if (!esYoDelChat(paraId, para, yo)) {
        nombre = para;
        id = paraId;
      } else if (!esYoDelChat(deId, de, yo)) {
        nombre = de;
        id = deId;
      }
    }
  }

  const op = operadorPorIdONombre(id, nombre);
  let finalNombre = String(op?.nombre || nombre || "Chat").trim();
  let finalId = String(op?.id || id || "").trim();
  if (esYoDelChat(finalId, finalNombre, yo)) {
    // No usar ficha propia aunque coincida en operators.
    finalNombre = nombre && !esYoDelChat("", nombre, yo) ? nombre : para && !paraSoyYo ? para : de && !deSoyYo ? de : "Chat";
    finalId = id && !esYoDelChat(id, "", yo) ? id : paraId && !paraSoyYo ? paraId : deId && !deSoyYo ? deId : "";
  }
  const fotoUrl =
    (!esYoDelChat(finalId, finalNombre, yo) && (op?.fotoUrl || fotosOperadorChat.get(finalId))) ||
    urlFotoVisibleChat(
      (paraSoyYo ? data.deFoto : data.paraFoto) ||
        data.paraFoto ||
        data.deFoto ||
        data.fotoUrl ||
        data.foto ||
        ""
    ) ||
    "";
  return { nombre: finalNombre || "Chat", id: finalId, fotoUrl };
}

function tituloChat(data) {
  const contacto = contactoDelChat({
    raiz: { data: () => data },
    snaps: [],
    nombre: "",
  });
  if (contacto.nombre && contacto.nombre !== "Chat") return contacto.nombre;
  const de = String(data?.deNombre || "").trim();
  const para = String(data?.paraNombre || "").trim();
  if (de && para) {
    if (esNombreGestorChat(de)) return para;
    if (esNombreGestorChat(para)) return de;
    return para || de;
  }
  if (de) return de;
  if (para) return para;
  const op = nombreDesdeOperador(data);
  if (op) return op;
  const sede = nombreSede(data);
  if (sede !== "Sede sin nombre") return sede;
  const quien = String(
    data?.nombre ||
      data?.usuario ||
      data?.email ||
      data?.correo ||
      data?.titulo ||
      data?.asunto ||
      ""
  ).trim();
  return quien || "Chat";
}

function horaListaChat(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) {
    return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  }
  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "short" });
}

function enriquecerContactoChat(contacto) {
  const base = contacto && typeof contacto === "object" ? { ...contacto } : {};
  const op = operadorPorIdONombre(base.id, base.nombre);
  if (op) {
    if (!base.id) base.id = op.id;
    if (!base.nombre) base.nombre = op.nombre;
    if (!base.fotoUrl) base.fotoUrl = op.fotoUrl || "";
    if (!base.data) base.data = op.data || {};
    if (!base.presencia) base.presencia = op.presencia || estadoPresenciaOperadorChat(op.data, op.id);
  }
  if (!base.fotoUrl && base.id) {
    base.fotoUrl = fotosOperadorChat.get(String(base.id)) || "";
  }
  if (!base.presencia) base.presencia = presenciaDeContactoChat(base);
  return base;
}

function pintarAvatarContacto(avatarEl, contacto) {
  if (!(avatarEl instanceof HTMLElement)) return;
  const c = enriquecerContactoChat(contacto);
  const nombre = String(c.nombre || c.id || "Perfil").trim() || "Perfil";
  const estado = presenciaDeContactoChat(c);
  const color = colorPresenciaChat(estado);

  avatarEl.replaceChildren();
  avatarEl.classList.add("chat-avatar");
  avatarEl.classList.toggle("is-online", estado === "online");
  avatarEl.classList.toggle("is-offline", estado === "offline");
  avatarEl.classList.toggle("is-ocupado", estado === "ocupado");
  avatarEl.setAttribute("data-presencia", estado);
  avatarEl.setAttribute("aria-hidden", "true");
  avatarEl.title = etiquetaPresenciaChat(estado);
  avatarEl.style.cssText = [
    "position:relative",
    "overflow:visible",
    "width:44px",
    "height:44px",
    "border-radius:50%",
    "display:grid",
    "place-items:center",
    "flex-shrink:0",
    `box-shadow:${estilosSombraAuraChat(color)}`,
  ].join(";");

  const aura = elChat("span", avatarEl);
  aura.className = "chat-avatar-aura";
  aura.setAttribute("aria-hidden", "true");
  aura.style.cssText = estilosCapaAuraChat(color);

  const ico = armarIconoPerfilChat(avatarEl);

  const img = elChat("img", avatarEl);
  img.className = "chat-avatar-img";
  img.alt = nombre;
  img.referrerPolicy = "no-referrer";
  img.decoding = "async";
  img.loading = "eager";
  img.hidden = true;
  img.style.cssText =
    "position:absolute;inset:0;z-index:2;width:100%;height:100%;object-fit:cover;border-radius:50%;display:none;background:#123018;";
  img.onerror = () => {
    img.hidden = true;
    img.style.display = "none";
    ico.hidden = false;
    ico.style.display = "";
  };

  avatarEl.append(aura, ico, img);
  pintarFotoListaOperarioChat(img, c, ico);
}

function normalizarParticipanteChat(v) {
  return String(v || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

/** Misma pareja de personas = misma conversación, sin importar el correoId. */
function claveParejaChat(data, nombreFallback = "") {
  const d = data || {};
  const deId = String(d.deId || d.deUid || d.fromId || "").trim().toLowerCase();
  const paraId = String(d.paraId || d.paraUid || d.toId || "").trim().toLowerCase();
  if (deId && paraId && deId !== paraId) {
    return `pair:${[deId, paraId].sort().join("|")}`;
  }
  const de = normalizarParticipanteChat(d.deNombre);
  const para = normalizarParticipanteChat(d.paraNombre);
  if (de && para && de !== para) {
    return `pair:${[de, para].sort().join("|")}`;
  }
  const titulo = String(nombreFallback || tituloChat(d) || "");
  const partes = titulo
    .split("·")
    .map((p) => normalizarParticipanteChat(p))
    .filter(Boolean);
  if (partes.length >= 2 && partes[0] !== partes[1]) {
    return `pair:${[partes[0], partes[1]].sort().join("|")}`;
  }
  return "";
}

function scoreGrupoChat(grupo) {
  const msgs = grupo.mensajes?.length || 0;
  const snaps = grupo.snaps?.length || 0;
  const raiz = grupo.raiz ? 1000 : 0;
  const ultimo =
    grupo.mensajes?.[grupo.mensajes.length - 1]?.en ||
    fechaAlertaMs(grupo.raiz?.data?.() || grupo.snaps?.[grupo.snaps.length - 1]?.data?.() || {});
  return raiz + msgs * 10 + snaps + ultimo / 1e12;
}

function fusionarDosGruposChat(dest, src) {
  if (!dest || !src || dest === src) return dest;
  const snapsVistos = new Set(dest.snaps.map((s) => s.id));
  for (const snap of src.snaps || []) {
    if (snapsVistos.has(snap.id)) continue;
    snapsVistos.add(snap.id);
    dest.snaps.push(snap);
  }
  const rutas = new Set([...(dest.rutas || []), ...(src.rutas || [])]);
  dest.rutas = [...rutas];
  if (!dest.raiz && src.raiz) {
    dest.raiz = src.raiz;
    dest.correoDocId = src.correoDocId || dest.correoDocId;
    dest.nombre = tituloChat(src.raiz.data() || {}) || dest.nombre;
  }
  if (src.raiz && dest.raiz) {
    const tDest = fechaAlertaMs(dest.raiz.data() || {});
    const tSrc = fechaAlertaMs(src.raiz.data() || {});
    if (tSrc >= tDest) {
      dest.raiz = src.raiz;
      dest.correoDocId = src.correoDocId || String(src.raiz.id);
      dest.nombre = tituloChat(src.raiz.data() || {}) || dest.nombre;
    }
  }
  if ((!dest.nombre || dest.nombre === "Chat") && src.nombre) dest.nombre = src.nombre;
  dest.desdeCache = Boolean(dest.desdeCache && src.desdeCache);
  return dest;
}

function unificarGruposPorPareja(map) {
  /** @type {Map<string, string>} */
  const parejaAClave = new Map();
  for (const [clave, grupo] of [...map.entries()]) {
    const data = grupo.raiz?.data?.() || grupo.snaps.find((s) => esConversacionRaiz(s.data() || {}))?.data?.() || grupo.snaps[0]?.data?.() || {};
    const pareja = claveParejaChat(data, grupo.nombre);
    if (!pareja) continue;
    const existente = parejaAClave.get(pareja);
    if (!existente) {
      parejaAClave.set(pareja, clave);
      continue;
    }
    if (existente === clave) continue;
    const a = map.get(existente);
    const b = grupo;
    if (!a) {
      parejaAClave.set(pareja, clave);
      continue;
    }
    const quedarseConA = scoreGrupoChat(a) >= scoreGrupoChat(b);
    if (quedarseConA) {
      if (chatAbiertoId === clave) chatAbiertoId = existente;
      fusionarDosGruposChat(a, b);
      map.delete(clave);
    } else {
      if (chatAbiertoId === existente) chatAbiertoId = clave;
      fusionarDosGruposChat(b, a);
      map.delete(existente);
      parejaAClave.set(pareja, clave);
    }
  }
  return map;
}

function autorMensajeChat(data) {
  const de = String(data?.deNombre || data?.autor || data?.de || "").trim();
  if (de) return de;
  return tituloChat(data);
}

function esMensajePropio(data) {
  const d = data || {};
  const deId = String(d.deId || d.deUid || d.fromId || "").trim();
  const deNombre = String(d.deNombre || d.autor || "").trim();
  if (esYoDelChat(deId, deNombre)) return true;
  const rol = String(d.de || d.rol || d.autor || "").trim().toLowerCase();
  if (rol === "gestor" || rol === "admin" || rol === "administrador") return true;
  return esNombreGestorChat(deNombre);
}

function claveChat(data, id) {
  const correoId = idCorreoPadre(data);
  if (correoId) return `correo:${correoId.toLowerCase()}`;
  const explicita = String(data?.conversacionId || data?.hiloId || data?.chatId || data?.threadId || data?.sala || "").trim();
  if (explicita) return `id:${explicita.toLowerCase()}`;
  return `correo:${String(id).toLowerCase()}`;
}

function mensajesDeAlerta(snap) {
    const data = snap.data() || {};
  const lista = mensajesCorreo(data, snap.ref?.path || snap.id).slice();
  const claveSub = snap.ref?.path || snap.id;
  if (subhilos.has(claveSub)) {
    for (const m of subhilos.get(claveSub)) {
      const n = normalizarMensaje(m, nombreSede(data));
      if (n) lista.push(n);
    }
  }
  const texto = textoAlerta(data);
  const rol = String(data.de || data.origen || data.autor || "").trim().toLowerCase();
  if (texto && texto !== "(sin texto de mensaje)") {
    const mismo = lista.some((m) => m.texto === texto);
    if (!mismo) {
      lista.push({
        texto,
        autor: rol === "gestor" || rol === "admin" ? "Gestor" : tituloChat(data),
        en: fechaAlertaMs(data),
        propia: rol === "gestor" || rol === "admin",
        medio: medioMensaje(data),
      });
    }
  }
  const vistos = new Set();
  return lista
    .filter((m) => {
      const firma = `${m.texto}|${m.medio?.url || ""}|${m.en || 0}`;
      if (vistos.has(firma)) return false;
      vistos.add(firma);
      return true;
    })
    .sort((a, b) => (a.en || 0) - (b.en || 0));
}

function docsCorreoActuales() {
  return docsChat.slice();
}

/** Permite a `usuarios.js` aportar documentos de la colección de chat. */
export function aplicarSnapshotCorreos(nombreColeccion, docs) {
  if (nombreColeccion === COLECCION_CHAT || nombreColeccion === "alertas y mensajes") {
    docsChat = docs || [];
  }
}

function mensajeDesdeDocChat(snap) {
  const data = snap.data() || {};
  // La raíz `conversacion` no se pinta como burbuja; solo los `mensaje`.
  if (esConversacionRaiz(data) && !esMensajeChat(data)) return [];
  const autor = autorMensajeChat(data);
  const propia = esMensajePropio(data);
  const texto = String(data.texto || data.mensaje || "").trim() || textoAlerta(data);
  const medio = medioMensaje(data);
  if ((!texto || texto === "(sin texto de mensaje)") && !medio) return [];
  return [
    {
      texto: texto === "(sin texto de mensaje)" ? "" : texto,
      autor,
      en: fechaAlertaMs(data),
      propia,
      medio,
    },
  ];
}

function gruposChat(docs) {
  const cache = leerCacheChat();
  const fuente = Array.isArray(docs) && docs.length ? docs : docsChat;
  /** @type {Map<string, any>} */
  const map = new Map();

  const asegurar = (clave, data, id) => {
    if (!map.has(clave)) {
      map.set(clave, {
        clave,
        nombre: tituloChat(data),
        snaps: [],
        rutas: [],
        correoDocId: id,
        mensajes: [],
        raiz: null,
      });
    }
    return map.get(clave);
  };

  // 1) Solo conversaciones dirigidas a mí o enviadas por mí.
  for (const snap of fuente) {
    const data = snap.data() || {};
    if (esNotificacionChat(data) || !esConversacionRaiz(data)) continue;
    if (!chatVisibleParaMi(data)) continue;
    const clave = `correo:${String(snap.id).toLowerCase()}`;
    const grupo = asegurar(clave, data, snap.id);
    grupo.raiz = snap;
    grupo.correoDocId = snap.id;
    grupo.nombre = tituloChat(data);
    grupo.snaps.push(snap);
    if (snap.ref?.path) grupo.rutas.push(snap.ref.path);
  }

  // 2) Mensajes solo de esas conversaciones visibles.
  for (const snap of fuente) {
    const data = snap.data() || {};
    if (esNotificacionChat(data) || esConversacionRaiz(data) || !esRespuestaChat(data)) continue;
    const padreId = idCorreoPadre(data);
    if (!padreId) continue;
    const clave = `correo:${padreId.toLowerCase()}`;
    if (!map.has(clave)) continue;
    const grupo = map.get(clave);
    grupo.snaps.push(snap);
    if (snap.ref?.path) grupo.rutas.push(snap.ref.path);
  }

  unificarGruposPorPareja(map);

  const grupos = [];
  for (const grupo of map.values()) {
    if (!grupoChatVisibleParaMi(grupo)) continue;
    // Sin documento raíz de conversación y sin mensajes vivos, no listar basura.
    if (!grupo.raiz && !grupo.snaps.some((s) => esMensajeChat(s.data() || {})) && !grupo.desdeCache) {
      continue;
    }
    grupo.snaps.sort((a, b) => fechaAlertaMs(a.data() || {}) - fechaAlertaMs(b.data() || {}));
    const vivos = [];
    const vistos = new Set();
    for (const snap of grupo.snaps) {
      for (const msg of mensajeDesdeDocChat(snap)) {
        const firma = `${msg.texto}|${msg.medio?.url || ""}|${msg.en || 0}`;
        if (vistos.has(firma)) continue;
        vistos.add(firma);
        vivos.push(msg);
      }
    }
    const cacheados = [];
    const parejaGrupo = claveParejaChat(
      grupo.raiz?.data?.() || grupo.snaps[0]?.data?.() || {},
      grupo.nombre
    );
    for (const gCache of Object.values(cache.grupos || {})) {
      if (gCache.clave === grupo.clave || (parejaGrupo && claveParejaChat({}, gCache.nombre || "") === parejaGrupo)) {
        cacheados.push(...(gCache.mensajes || []));
      }
    }
    grupo.mensajes = fusionarMensajesCache(vivos, cacheados);
    if (grupo.raiz) grupo.nombre = tituloChat(grupo.raiz.data() || {}) || grupo.nombre;
    else if (!grupo.nombre || grupo.nombre === "Chat") {
      grupo.nombre = cache.grupos?.[grupo.clave]?.nombre || grupo.nombre || "Chat";
    }
    if (grupo.correoDocId) grupo.clave = `correo:${String(grupo.correoDocId).toLowerCase()}`;
    if (grupo.mensajes.length || grupo.raiz) grupos.push(grupo);
  }
  grupos.sort((a, b) => {
    const ta = a.mensajes[a.mensajes.length - 1]?.en || fechaAlertaMs(a.raiz?.data?.() || a.snaps[a.snaps.length - 1]?.data() || {});
    const tb = b.mensajes[b.mensajes.length - 1]?.en || fechaAlertaMs(b.raiz?.data?.() || b.snaps[b.snaps.length - 1]?.data() || {});
    return tb - ta;
  });
  persistirGruposEnCache(grupos);
  return grupos;
}

function pedirSubhilo() {
  /* Los mensajes viven en la misma colección `alertas y mensajes` con correoId. */
}

function horaChat(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function resumenMensaje(msg) {
  if (msg?.texto) return msg.texto;
  if (msg?.medio?.tipo === "imagen") return "Foto";
  if (msg?.medio?.tipo === "video") return "Video";
  if (msg?.medio?.tipo === "audio") return "Audio";
  if (msg?.medio) return msg.medio.nombre || "Archivo";
  return "";
}

function claseArchivo(file) {
  const t = file?.type || "";
  if (t.startsWith("image/")) return "imagen";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  return "archivo";
}

function limpiarArchivoChat() {
  if (chatArchivoUrl) URL.revokeObjectURL(chatArchivoUrl);
  chatArchivo = null;
  chatArchivoUrl = "";
}

function cloudinaryUploadPreset() {
  try {
    const presetLs = String(localStorage.getItem(CLOUDINARY_UPLOAD_PRESET_KEY) || "").trim();
    if (presetLs) return presetLs;
  } catch {
    /* ignore */
  }
  return CLOUDINARY_UPLOAD_PRESET_DEFAULT;
}

async function subirArchivoCloudinaryChat(archivo, correoId) {
  const preset = cloudinaryUploadPreset();
  if (!preset) return null;
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/auto/upload`;
  const fd = new FormData();
  fd.append("file", archivo);
  fd.append("upload_preset", preset);
  fd.append("folder", `repdimar/chats/${String(correoId || "general").replace(/[^\w\-./]+/g, "_")}`);
  fd.append("resource_type", "auto");
  const res = await fetch(url, { method: "POST", body: fd });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Cloudinary ${res.status}: ${txt || "Error de subida"}`);
  }
  const out = await res.json();
  const secureUrl = String(out?.secure_url || out?.url || "").trim();
  if (!secureUrl) throw new Error("Cloudinary no devolvió URL segura.");
  return secureUrl;
}

async function archivoADataUrlChat(archivo) {
  return await new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result || ""));
    lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
    lector.readAsDataURL(archivo);
  });
}

async function resolverUrlMedioChat(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (/^(https?:\/\/|data:|blob:)/i.test(raw)) return raw;
  try {
    if (/^gs:\/\//i.test(raw)) {
      return await getDownloadURL(storageRef(storage, raw));
    }
    if (/^(alertas y mensajes|operators)\//i.test(raw)) {
      return await getDownloadURL(storageRef(storage, raw));
    }
  } catch (e) {
    console.warn("resolver medio chat:", e?.message || e);
  }
  return raw;
}

function cerrarPreviewImagenChat(hostDoc = document) {
  hostDoc.getElementById("repdimar-chat-media-preview")?.remove();
}

function abrirPreviewImagenChat(medio, anclaEl = null) {
  const hostDoc = anclaEl?.ownerDocument || document;
  cerrarPreviewImagenChat(hostDoc);
  // Anclar solo al bezel (ya es position:relative). Nunca forzar position en el panel flotante.
  const host =
    anclaEl?.closest?.(".chat-phone-bezel") ||
    hostDoc.querySelector?.("#repdimar-chat-phone .chat-phone-bezel") ||
    anclaEl?.closest?.("#repdimar-chat-phone") ||
    hostDoc.getElementById("repdimar-chat-phone") ||
    hostDoc.body;
  const overlay = hostDoc.createElement("div");
  overlay.id = "repdimar-chat-media-preview";
  overlay.className = "chat-media-preview";
  overlay.innerHTML = `
    <div class="chat-media-preview-backdrop" data-act="cerrar"></div>
    <div class="chat-media-preview-card">
      <button type="button" class="chat-media-preview-cerrar" data-act="cerrar" aria-label="Cerrar">×</button>
      <img class="chat-media-preview-img" alt="Vista previa" />
    </div>
  `;
  const img = overlay.querySelector(".chat-media-preview-img");
  if (img) {
    img.src = medio?.url || "";
    img.alt = medio?.nombre || "Imagen";
  }
  overlay.addEventListener("click", (ev) => {
    if (ev.target?.getAttribute?.("data-act") === "cerrar") cerrarPreviewImagenChat(hostDoc);
  });
  hostDoc.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape") cerrarPreviewImagenChat(hostDoc);
    },
    { once: true }
  );
  host.appendChild(overlay);
}

function nodoMedio(medio) {
  if (!medio) return null;
  if (medio.tipo === "archivo") {
    const tipado = tipoMedioDesdeTexto("", medio.mime || "", medio.url || "", medio.nombre || "");
    if (tipado && tipado !== "archivo") medio.tipo = tipado;
  }
  if (medio.tipo === "imagen") {
    const img = elChat("img");
    img.className = "chat-medio is-previewable";
    img.alt = medio.nombre || "Imagen";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.style.cursor = "zoom-in";
    // Mostrar ya si es URL directa; resolver luego si es gs:// o ruta Storage.
    if (/^(https?:\/\/|data:|blob:)/i.test(String(medio.url || ""))) img.src = medio.url;
    void resolverUrlMedioChat(medio.url).then((urlOk) => {
      if (!urlOk) return;
      medio.url = urlOk;
      if (img.src !== urlOk) img.src = urlOk;
    });
    img.addEventListener("error", () => {
      img.classList.add("is-broken");
      img.alt = (medio.nombre || "Imagen") + " (no se pudo cargar)";
    });
    img.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      abrirPreviewImagenChat(medio, img);
    });
    return img;
  }
  if (medio.tipo === "video") {
    const video = elChat("video");
    video.className = "chat-medio";
    video.controls = true;
    video.preload = "metadata";
    void resolverUrlMedioChat(medio.url).then((urlOk) => {
      if (urlOk) {
        medio.url = urlOk;
        video.src = urlOk;
      }
    });
    return video;
  }
  if (medio.tipo === "audio") {
    const audio = elChat("audio");
    audio.className = "chat-audio";
    audio.controls = true;
    void resolverUrlMedioChat(medio.url).then((urlOk) => {
      if (urlOk) {
        medio.url = urlOk;
        audio.src = urlOk;
      }
    });
    return audio;
  }
  const a = elChat("a");
  a.className = "chat-archivo";
  a.href = "#";
  a.textContent = medio.nombre || "Abrir archivo";
  void resolverUrlMedioChat(medio.url).then((urlOk) => {
    if (urlOk) {
      medio.url = urlOk;
      a.href = urlOk;
    }
  });
  return a;
}

const SVG_BOCINA = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16.5 8.5a4 4 0 0 1 0 7"/><path d="M19 6a7 7 0 0 1 0 12"/></svg>`;
const SVG_CHAT_HOJA = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5h8.5A1.5 1.5 0 0 1 14 8v4.2a1.5 1.5 0 0 1-1.5 1.5H7.2L4.5 16.5v-2.8H4A1.5 1.5 0 0 1 2.5 12.2V8A1.5 1.5 0 0 1 4 6.5z"/><rect x="12.5" y="9" width="9" height="12" rx="1.2"/><path d="M14.5 12.2h5M14.5 15h5M14.5 17.8h3.2"/></svg>`;
const SVG_CHAT_NUEVO = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.8h9.2A1.6 1.6 0 0 1 14.8 8.4v5.2a1.6 1.6 0 0 1-1.6 1.6H8.1L5 18.2v-2.8H4A1.6 1.6 0 0 1 2.4 13.8V8.4A1.6 1.6 0 0 1 4 6.8z"/><circle cx="18.2" cy="6.2" r="4.1" fill="#25d366" stroke="#0b1a10" stroke-width="1.2"/><path d="M18.2 4.4v3.6M16.4 6.2h3.6" stroke="#06240f" stroke-width="1.6"/></svg>`;
const SVG_PERFIL_CHAT = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.4"/><path d="M5 19.2c1.4-3.2 3.8-4.8 7-4.8s5.6 1.6 7 4.8"/></svg>`;

function armarIconoPerfilChat(host) {
  const ico = elChat("span", host);
  ico.className = "chat-avatar-icono";
  ico.setAttribute("aria-hidden", "true");
  ico.innerHTML = SVG_PERFIL_CHAT;
  ico.style.cssText = [
    "position:absolute",
    "inset:0",
    "z-index:1",
    "display:grid",
    "place-items:center",
    "border-radius:50%",
    "background:linear-gradient(145deg,#1a7a22,#0d4a12)",
    "color:#e8f8ec",
    "pointer-events:none",
  ].join(";");
  return ico;
}

function asegurarTiposAlertas() {
  const lista = $("usuarios-alertas-lista");
  if (!lista || $("usuarios-alertas-tipos")) return;
  const bar = document.createElement("div");
  bar.id = "usuarios-alertas-tipos";
  bar.className = "alertas-tipos";
  bar.innerHTML = `
    <button type="button" data-vista="notificacion" aria-label="Notificaciones" title="Notificaciones">
      ${SVG_BOCINA}
      <span class="alertas-tipo-cuenta" data-cuenta="notificacion" hidden></span>
    </button>
    <button type="button" data-vista="mail" aria-label="Chat interno" title="Chat interno">
      ${SVG_CHAT_HOJA}
      <span class="alertas-tipo-cuenta" data-cuenta="mail" hidden></span>
    </button>
  `;
  lista.before(bar);
  bar.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-vista]");
    if (!btn) return;
    if (btn.getAttribute("data-vista") === "mail") {
      vistaAlertas = "notificacion";
      void abrirListaChatsComoApp();
      return;
    }
    vistaAlertas = "notificacion";
    setVentanaPrincipalChatsAbierta(false);
    pintarPanelAlertas(docsAlertas);
  });
}

function marcarTiposAlertas(nAvisos, nCorreos) {
  const bar = $("usuarios-alertas-tipos");
  if (!bar) return;
  const principalAbierta = chatAppActiva();
  bar.querySelectorAll("button[data-vista]").forEach((btn) => {
    const vista = btn.getAttribute("data-vista");
    const n = vista === "mail" ? nCorreos : nAvisos;
    btn.classList.toggle("is-on", vista === "mail" ? principalAbierta : !principalAbierta);
    const cuenta = btn.querySelector("[data-cuenta]");
    if (!cuenta) return;
    cuenta.hidden = n <= 0;
    cuenta.textContent = n > 99 ? "99+" : String(n);
  });
}

async function guardarEstadoAlerta(id, clave, nombre, est, coleccion = COLECCION_ALERTAS) {
  const terminal = clave === "aprobada" || clave === "rechazada" || clave === "rechazado";
  const parche = terminal
    ? selloAlertaRevisada({ estado: clave, estadoEtiqueta: nombre })
    : { estado: clave, estadoEtiqueta: nombre, actualizadoEn: Timestamp.now() };
  await updateDoc(doc(db, coleccion, id), parche);
  setTexto(est, `Estado: ${nombre}.`);
}

function fechaAlertaLegible(data) {
    const ms = fechaAlertaMs(data);
  if (!ms) return "";
  return new Date(ms).toLocaleString("es-ES", {
          day: "2-digit",
          month: "short",
    year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
  });
}

function estadoActualAlerta(data) {
  const crudo = String(data?.estadoEtiqueta || data?.estado || data?.status || data?.situacion || "").trim();
  return crudo ? etiquetaEstado(crudo) : "Sin estado";
}

function remitenteAlerta(data) {
  const d = data || {};
  return (
    String(
      d.deNombre ||
        d.remitente ||
        d.autorNombre ||
        d.nombre ||
        d.usuario ||
        d.de ||
        d.from ||
        d.email ||
        d.correo ||
        ""
    ).trim() || ""
  );
}

function enlaceUtilAlerta(data) {
  const d = data || {};
  for (const clave of ["url", "link", "href", "enlace", "destinoUrl", "ruta", "pantalla", "page"]) {
    const s = String(d[clave] || "").trim();
    if (!s) continue;
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[a-z0-9._-]+\.html(\?[#\w=&%-]*)?$/i.test(s)) return s;
  }
  return "";
}

function coleccionSnapAlerta(snap) {
  return coleccionDeSnapChat(snap);
}

function cerrarDialogoDetalleAlerta() {
  const limpiarEnDoc = (doc) => {
    if (!doc) return;
    doc.getElementById("repdimar-alerta-detalle")?.remove();
    doc.querySelectorAll(".alerta-detalle-dialog").forEach((el) => el.remove());
  };
  limpiarEnDoc(document);
  try {
    limpiarEnDoc(chatAppWin?.document || null);
  } catch {
    /* ignore */
  }
}

function grupoChatDesdeAviso(snap) {
  const id = String(snap?.id || "").trim();
  if (!id) return null;
  const grupos = gruposChat(docsCorreoActuales());
  return (
    grupos.find(
      (g) =>
        String(g.correoDocId || "").toLowerCase() === id.toLowerCase() ||
        (g.snaps || []).some((s) => s.id === id) ||
        String(g.clave || "").toLowerCase() === `correo:${id.toLowerCase()}`
    ) || null
  );
}

function abrirDialogoDetalleAlerta(snap, est, anclaEl) {
  cerrarDialogoDetalleAlerta();
  const hostDoc = anclaEl?.ownerDocument || document;
  const data = snap.data() || {};
  const id = snap.id;
  const coleccion = coleccionSnapAlerta(snap);
  const titulo = tituloAlerta(data);
  const texto = textoAlerta(data);
  const sede = nombreSede(data);
  const fechaStr = fechaAlertaLegible(data) || "Sin fecha";
  const estadoTxt = estadoActualAlerta(data);
  const tipo = tipoDocumento(data) || "notificación";
  const de = remitenteAlerta(data);
  const enlace = enlaceUtilAlerta(data);
  const opciones = opcionesEstado(data);
  const estadoClaveActual = String(data.estado || "").trim().toLowerCase();

  const overlay = hostDoc.createElement("div");
  overlay.id = "repdimar-alerta-detalle";
  overlay.className = "alerta-detalle-dialog";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "repdimar-alerta-detalle-titulo");

  const card = hostDoc.createElement("div");
  card.className = "alerta-detalle-card";
  card.innerHTML = `
    <header class="alerta-detalle-head">
      <div class="alerta-detalle-head-text">
        <p class="alerta-detalle-kicker">Notificación</p>
        <h3 id="repdimar-alerta-detalle-titulo"></h3>
      </div>
      <button type="button" class="alerta-detalle-cerrar" data-act="cerrar" aria-label="Cerrar">×</button>
    </header>
    <div class="alerta-detalle-meta" data-meta></div>
    <section class="alerta-detalle-cuerpo">
      <h4>Mensaje</h4>
      <div class="alerta-detalle-mensaje" data-mensaje></div>
    </section>
    <section class="alerta-detalle-estados">
      <h4>Cambiar estado</h4>
      <div class="alerta-detalle-estados-grid" data-estados></div>
      <p class="alerta-detalle-estado-hint" data-estado-hint></p>
    </section>
    <footer class="alerta-detalle-acciones">
      <button type="button" class="alerta-detalle-btn alerta-detalle-btn-secundario" data-act="cerrar">Cerrar</button>
      <button type="button" class="alerta-detalle-btn alerta-detalle-btn-secundario" data-act="vista" hidden>Marcar vista</button>
      <a class="alerta-detalle-btn alerta-detalle-btn-enlace" data-act="enlace" hidden rel="noopener noreferrer">Abrir enlace</a>
      <button type="button" class="alerta-detalle-btn alerta-detalle-btn-primario" data-act="guardar-vista">Listo</button>
    </footer>
  `;

  const tituloEl = card.querySelector("#repdimar-alerta-detalle-titulo");
  if (tituloEl) tituloEl.textContent = titulo;

  const meta = card.querySelector("[data-meta]");
  if (meta) {
    const filas = [
      ["Fecha", fechaStr],
      ["Sede", sede],
      ["Estado", estadoTxt],
      ["Tipo", tipo],
    ];
    if (de) filas.push(["De", de]);
    filas.push(["ID", id]);
    for (const [label, valor] of filas) {
      const item = hostDoc.createElement("div");
      item.className = "alerta-detalle-meta-item";
      const lab = hostDoc.createElement("span");
      lab.textContent = label;
      const val = hostDoc.createElement("strong");
      val.textContent = valor;
      item.append(lab, val);
      meta.appendChild(item);
    }
  }

  const mensajeEl = card.querySelector("[data-mensaje]");
  if (mensajeEl) mensajeEl.textContent = texto;

  const hint = card.querySelector("[data-estado-hint]");
  const grid = card.querySelector("[data-estados]");
  const pintarEstadosActivos = (claveOn) => {
    grid?.querySelectorAll("button[data-estado]").forEach((btn) => {
      btn.classList.toggle("is-on", String(btn.getAttribute("data-estado") || "").toLowerCase() === claveOn);
    });
  };
  if (grid) {
    for (const [clave, nombre] of opciones) {
      const op = hostDoc.createElement("button");
      op.type = "button";
      op.className = "alerta-detalle-estado-btn";
      op.setAttribute("data-estado", clave);
      op.textContent = nombre;
      if (estadoClaveActual === clave.toLowerCase()) op.classList.add("is-on");
      op.addEventListener("click", () => {
        void guardarEstadoAlerta(id, clave, nombre, est, coleccion)
          .then(() => {
            pintarEstadosActivos(clave.toLowerCase());
            if (hint) hint.textContent = `Estado actualizado: ${nombre}`;
            const estadoMeta = [...(meta?.querySelectorAll(".alerta-detalle-meta-item") || [])].find((el) =>
              el.querySelector("span")?.textContent === "Estado"
            );
            const fuerte = estadoMeta?.querySelector("strong");
            if (fuerte) fuerte.textContent = nombre;
            pintarVentanaListaChats();
            if ($("usuarios-alertas-lista")) pintarPanelAlertas(docsAlertas);
          })
          .catch((e) => {
            if (hint) hint.textContent = e?.message || "No se pudo guardar el estado.";
            setTexto(est, e?.message || "No se pudo guardar el estado.");
          });
      });
      grid.appendChild(op);
    }
  }
  if (hint) hint.textContent = `Estado actual: ${estadoTxt}`;

  const btnEnlace = card.querySelector('[data-act="enlace"]');
  if (btnEnlace instanceof HTMLAnchorElement && enlace) {
    btnEnlace.hidden = false;
    btnEnlace.href = enlace;
    if (/^https?:\/\//i.test(enlace)) btnEnlace.target = "_blank";
  }

  const cerrar = () => cerrarDialogoDetalleAlerta();
  card.querySelectorAll('[data-act="cerrar"]').forEach((btn) => btn.addEventListener("click", cerrar));
  card.querySelector('[data-act="guardar-vista"]')?.addEventListener("click", () => {
    void marcarDocumentoLeidoParaMi(snap).finally(() => {
      actualizarBadgeAlertas();
      pintarVentanaListaChats();
      if ($("usuarios-alertas-lista")) pintarPanelAlertas(docsAlertas);
      setTexto(est, "Notificación vista en esta app.");
      cerrar();
    });
  });
  card.querySelector('[data-act="vista"]')?.addEventListener("click", () => {
    void marcarDocumentoLeidoParaMi(snap).then(() => {
      actualizarBadgeAlertas();
      pintarVentanaListaChats();
      if ($("usuarios-alertas-lista")) pintarPanelAlertas(docsAlertas);
      setTexto(est, "Notificación marcada como vista.");
      if (hint) hint.textContent = "Marcada como vista en esta app.";
    });
  });

  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) cerrar();
  });
  hostDoc.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape") cerrar();
    },
    { once: true }
  );

  overlay.appendChild(card);
  hostDoc.body.appendChild(overlay);
  card.querySelector('[data-act="guardar-vista"]')?.focus();

  void marcarDocumentoLeidoParaMi(snap).then((ok) => {
    if (!ok) return;
    actualizarBadgeAlertas();
    pintarVentanaListaChats();
    if ($("usuarios-alertas-lista")) pintarPanelAlertas(docsAlertas);
  });
}

function armarNotificacion(snap, est) {
  const data = snap.data() || {};
  const id = snap.id;
  const leida = esAlertaLeida(data, id);
  const fechaStr = fechaAlertaLegible(data);
  const estadoTxt = estadoActualAlerta(data);
  const titulo = tituloAlerta(data);
  const texto = textoAlerta(data);
  const esChatAviso = esConversacionRaiz(data);

  const wrap = document.createElement("button");
  wrap.type = "button";
  wrap.className = "alerta-item alerta-notificacion" + (leida ? "" : " no-leida");
  wrap.title = esChatAviso ? "Abrir chat" : "Abrir notificación";

    const meta = document.createElement("div");
    meta.className = "alerta-meta";
    meta.textContent = fechaStr || id.slice(0, 14);
    wrap.appendChild(meta);

  const tit = document.createElement("div");
  tit.className = "alerta-titulo";
  tit.textContent = titulo;
  wrap.appendChild(tit);

  const sede = document.createElement("div");
  sede.className = "alerta-sede";
  sede.textContent = `Sede: ${nombreSede(data)}`;
  wrap.appendChild(sede);

  const estado = document.createElement("div");
  estado.className = "alerta-estado-actual";
  estado.textContent = esChatAviso ? "Chat sin leer" : estadoTxt;
  wrap.appendChild(estado);

  if (texto && texto !== "(sin texto de mensaje)") {
    const p = document.createElement("div");
    p.className = "alerta-texto";
    p.textContent = truncarTextoUi(texto, 110);
    wrap.appendChild(p);
  }

  const hint = document.createElement("div");
  hint.className = "alerta-abrir-hint";
  hint.textContent = esChatAviso ? "Clic para abrir el chat" : "Clic para ver opciones";
  wrap.appendChild(hint);

  wrap.addEventListener("click", () => {
    if (esChatAviso) {
      const grupo = grupoChatDesdeAviso(snap);
      void marcarDocumentoLeidoParaMi(snap).then(() => {
        wrap.classList.remove("no-leida");
        actualizarBadgeAlertas();
        pintarVentanaListaChats();
      });
      if (grupo) {
        abrirGrupoChat(grupo);
        setTexto(est, `Chat abierto: ${grupo.nombre || "conversación"}`);
        return;
      }
    }
    abrirDialogoDetalleAlerta(snap, est, wrap);
    wrap.classList.remove("no-leida");
  });

  return wrap;
}

function firmaConversacion(grupo) {
  const msgs = grupo?.mensajes || [];
  const ult = msgs[msgs.length - 1];
  return `${grupo?.clave}|${msgs.length}|${ult?.en || 0}|${ult?.texto || ""}|${ult?.medio?.url || ""}|${chatEmojiAbierto ? 1 : 0}|${chatArchivo ? chatArchivo.name : ""}|${chatEnviando ? 1 : 0}|${chatPhoneMin ? 1 : 0}`;
}

function idCorreoDeGrupo(grupo) {
  return String(grupo?.correoDocId || String(grupo?.clave || "").replace(/^correo:/i, "")).trim();
}

function quitarChatDelCacheLocal(clave, correoId) {
  const cache = leerCacheChat();
  const grupos = { ...(cache.grupos || {}) };
  if (clave) delete grupos[clave];
  if (correoId) delete grupos[`correo:${String(correoId).toLowerCase()}`];
  const borrador = { ...(cache.borrador || {}) };
  if (clave) delete borrador[clave];
  guardarCacheChat({
    grupos,
    borrador,
    abiertoId: cache.abiertoId === clave ? "" : cache.abiertoId,
  });
}

function cerrarDialogoEliminarChat() {
  document.getElementById("repdimar-chat-borrar-dialog")?.remove();
  if (chatAppActiva()) {
    chatAppWin.document.getElementById("repdimar-chat-borrar-dialog")?.remove();
  }
}

function pedirConfirmacionEliminarChat(nombreContacto) {
  return new Promise((resolve) => {
    cerrarDialogoEliminarChat();
    const hostDoc = chatAppActiva() ? chatAppWin.document : document;
    const overlay = hostDoc.createElement("div");
    overlay.id = "repdimar-chat-borrar-dialog";
    overlay.className = "chat-borrar-dialog";
    overlay.setAttribute("role", "alertdialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "repdimar-chat-borrar-titulo");
    overlay.innerHTML = `
      <div class="chat-borrar-card">
        <h3 id="repdimar-chat-borrar-titulo">Eliminar chat</h3>
        <p>¿Eliminar definitivamente el chat con <strong></strong>?</p>
        <p class="chat-borrar-aviso">Se borrará de la base de datos la conversación y todos sus mensajes. Esta acción no se puede deshacer.</p>
        <div class="chat-borrar-acciones">
          <button type="button" class="chat-borrar-cancelar" data-act="no">Cancelar</button>
          <button type="button" class="chat-borrar-confirmar" data-act="si">Eliminar definitivamente</button>
        </div>
      </div>
    `;
    const fuerte = overlay.querySelector("strong");
    if (fuerte) fuerte.textContent = nombreContacto || "este contacto";
    const cerrar = (ok) => {
      overlay.remove();
      resolve(ok);
    };
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay) cerrar(false);
    });
    overlay.querySelector('[data-act="no"]')?.addEventListener("click", () => cerrar(false));
    overlay.querySelector('[data-act="si"]')?.addEventListener("click", () => cerrar(true));
    hostDoc.addEventListener(
      "keydown",
      (ev) => {
        if (ev.key === "Escape") cerrar(false);
      },
      { once: true }
    );
    hostDoc.body.appendChild(overlay);
    overlay.querySelector('[data-act="no"]')?.focus();
  });
}

async function recolectarIdsChatABorrar(grupo, correoId) {
  const ids = new Set();
  if (correoId) ids.add(correoId);
  for (const snap of grupo?.snaps || []) {
    if (snap?.id) ids.add(snap.id);
    const data = snap.data?.() || {};
    const padre = idCorreoPadre(data);
    if (padre) ids.add(padre);
  }
  for (const d of docsChat) {
    const data = d.data() || {};
    if (correoId && (d.id === correoId || idCorreoPadre(data) === correoId)) ids.add(d.id);
  }
  if (correoId) {
    for (const campo of ["correoId", "correo_id", "parentId"]) {
      try {
        const q = query(collection(db, COLECCION_CHAT), where(campo, "==", correoId));
        const hijos = await getDocs(q);
        hijos.forEach((d) => ids.add(d.id));
      } catch (e) {
        console.warn(`buscar mensajes por ${campo}:`, e);
      }
    }
    try {
      const padre = await getDoc(doc(db, COLECCION_CHAT, correoId));
      if (padre.exists()) ids.add(padre.id);
    } catch (e) {
      console.warn("leer conversacion padre:", e);
    }
  }
  return ids;
}

async function eliminarChatCompleto(grupo, est = null) {
  const correoId = idCorreoDeGrupo(grupo);
  const clave = grupo?.clave || (correoId ? `correo:${correoId.toLowerCase()}` : "");
  const nombre = contactoDelChat(grupo).nombre || grupo?.nombre || "este chat";
  if (!correoId && !grupo?.snaps?.length) {
    throw new Error("No se encontró el chat para eliminar.");
  }

  const ok = await pedirConfirmacionEliminarChat(nombre);
  if (!ok) return false;

  setTexto(est, `Eliminando chat con ${nombre}…`);
  const ids = await recolectarIdsChatABorrar(grupo, correoId);
  if (!ids.size) throw new Error("No hay documentos para borrar en la base.");

  const fallos = [];
  for (const id of ids) {
    try {
      await deleteDoc(doc(db, COLECCION_CHAT, id));
    } catch (e) {
      fallos.push(id);
      console.warn("eliminar doc chat:", id, e);
    }
  }

  // Segunda pasada por si quedaron hijos tras borrar el padre.
  if (correoId) {
    try {
      const q = query(collection(db, COLECCION_CHAT), where("correoId", "==", correoId));
      const restos = await getDocs(q);
      for (const d of restos.docs) {
        try {
          await deleteDoc(d.ref);
          ids.add(d.id);
        } catch (e) {
          fallos.push(d.id);
        }
      }
    } catch {
      /* ignore */
    }
  }

  docsChat = docsChat.filter((d) => !ids.has(d.id));
  quitarChatDelCacheLocal(clave, correoId);
  if (chatAbiertoId === clave || chatAbiertoId === `correo:${String(correoId || "").toLowerCase()}`) {
    chatAbiertoId = "";
    chatBorrador = "";
    chatEmojiAbierto = false;
    limpiarArchivoChat();
    firmaChatPintada = "";
    cerrarTelefonoChat(true);
  }
  mostrarListaEnAppChats();
  pintarVentanaPrincipalChats();
  pintarPanelAlertas(docsAlertas);

  if (fallos.length) {
    throw new Error(`No se pudieron borrar ${fallos.length} documento(s) de la base.`);
  }
  setTexto(est, `Chat con ${nombre} eliminado de la base de datos.`);
  return true;
}

function cerrarMenusChatAbiertos(excepto = null) {
  document.querySelectorAll(".chat-menu-acciones").forEach((el) => {
    if (excepto && el === excepto) return;
    el.hidden = true;
  });
  if (chatAppActiva()) {
    chatAppWin.document.querySelectorAll(".chat-menu-acciones").forEach((el) => {
      if (excepto && el === excepto) return;
      el.hidden = true;
    });
  }
}

function armarBotonEliminarChat(grupo, est, { compacto = false } = {}) {
  const wrap = elChat("div");
  wrap.className = "chat-menu-wrap";
  const btn = elChat("button", wrap);
  btn.type = "button";
  btn.className = compacto ? "chat-menu-btn chat-menu-btn-fila" : "chat-menu-btn";
  btn.setAttribute("aria-label", "Opciones del chat");
  btn.title = "Opciones";
  btn.textContent = "⋮";
  const menu = elChat("div", wrap);
  menu.className = "chat-menu-acciones";
  menu.hidden = true;
  const borrar = elChat("button", wrap);
  borrar.type = "button";
  borrar.className = "chat-menu-item chat-menu-item-peligro";
  borrar.textContent = "Eliminar chat";
  borrar.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menu.hidden = true;
    void eliminarChatCompleto(grupo, est).catch((e) => {
      setTexto(est, e?.message || "No se pudo eliminar el chat.");
    });
  });
  menu.appendChild(borrar);
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const abrir = menu.hidden;
    cerrarMenusChatAbiertos();
    menu.hidden = !abrir;
  });
  wrap.append(btn, menu);
  return wrap;
}

function ordenPresenciaChatValor(estado) {
  if (estado === "online") return 0;
  if (estado === "ocupado") return 1;
  return 2;
}

function armarCabeceraGrupoPresenciaChat(estado, host) {
  const cab = elChat("div", host);
  cab.className = "chat-contactos-grupo";
  cab.textContent = tituloGrupoPresenciaChat(estado);
  cab.style.cssText = [
    "padding:10px 14px 4px",
    "font-size:0.72rem",
    "font-weight:700",
    "letter-spacing:0.06em",
    "text-transform:uppercase",
    `color:${colorPresenciaChat(estado)}`,
  ].join(";");
  return cab;
}

/** Avatar + aura (misma construcción que Nuevo chat). */
function armarAvatarConAuraChat(contacto, host) {
  const c = enriquecerContactoChat(contacto);
  const estado = presenciaDeContactoChat(c);
  const colorEstado = colorPresenciaChat(estado);
  const wrap = elChat("span", host);
  wrap.className = "chat-contacto-avatar chat-avatar";
  wrap.classList.add(
    estado === "online" ? "is-online" : estado === "ocupado" ? "is-ocupado" : "is-offline"
  );
  wrap.setAttribute("data-presencia", estado);
  wrap.title = etiquetaPresenciaChat(estado);
  wrap.style.cssText = [
    "position:relative",
    "overflow:visible",
    "flex:0 0 auto",
    "width:48px",
    "height:48px",
    "border-radius:50%",
    "display:block",
    `box-shadow:${estilosSombraAuraChat(colorEstado)}`,
  ].join(";");

  const aura = elChat("span", host);
  aura.className = "chat-contacto-aura";
  aura.setAttribute("aria-hidden", "true");
  aura.style.cssText = estilosCapaAuraChat(colorEstado);

  const ico = armarIconoPerfilChat(host);

  const img = elChat("img", host);
  img.className = "chat-avatar-img";
  img.hidden = true;
  img.style.cssText =
    "position:absolute;inset:0;z-index:2;width:100%;height:100%;border-radius:50%;object-fit:cover;display:none;background:#123018;box-shadow:0 0 0 2px #0c120e;";
  wrap.append(aura, ico, img);
  pintarFotoListaOperarioChat(img, c, ico);
  return wrap;
}

function armarListaChats(grupos) {
  const lista = elChat("div");
  lista.className = "chat-lista";
  lista.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:10px 12px 14px;overflow:visible;";
  const est = $("usuarios-alertas-estado") || $("repdimar-chats-principal-foot");
  const ordenados = [...(grupos || [])].map((grupo) => {
    const contacto = enriquecerContactoChat(contactoDelChat(grupo));
    grupo.nombre = contacto.nombre;
    const presencia = presenciaDeContactoChat(contacto);
    return { grupo, contacto, presencia };
  });
  ordenados.sort((a, b) => {
    const pa = ordenPresenciaChatValor(a.presencia);
    const pb = ordenPresenciaChatValor(b.presencia);
    if (pa !== pb) return pa - pb;
    return String(a.contacto.nombre || "").localeCompare(String(b.contacto.nombre || ""), "es", {
      sensitivity: "base",
    });
  });

  let grupoActual = "";
  for (const item of ordenados) {
    const { grupo, contacto, presencia } = item;
    if (presencia !== grupoActual) {
      grupoActual = presencia;
      lista.appendChild(armarCabeceraGrupoPresenciaChat(presencia, lista));
    }
    const ultimo = grupo.mensajes[grupo.mensajes.length - 1];
    const sinLeer = grupoChatSinLeer(grupo);
    const nNuevos = contarMensajesSinLeerGrupo(grupo);

    const fila = elChat("article", lista);
    fila.className =
      "chat-contacto-fila chat-fila-wrap" +
      (sinLeer ? " no-leida" : "") +
      (grupo.clave === chatAbiertoId ? " is-on" : "");
    fila.tabIndex = 0;
    fila.setAttribute("role", "button");
    fila.setAttribute(
      "aria-label",
      `${etiquetaPresenciaChat(presencia)}. Chat con ${contacto.nombre}` +
        (nNuevos ? `. ${nNuevos} mensaje${nNuevos === 1 ? "" : "s"} nuevo${nNuevos === 1 ? "" : "s"}` : "")
    );
    fila.style.cssText =
      "display:flex;align-items:center;gap:12px;overflow:visible;padding:12px 10px;cursor:pointer;border:1px solid #2a3a2e;border-radius:8px;background:#121812;color:#f2f2f2;";

    const avatar = armarAvatarConAuraChat(contacto, lista);

    const cuerpo = elChat("div", lista);
    cuerpo.className = "chat-fila-cuerpo";
    cuerpo.style.cssText = "min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;";
    const linea = elChat("div", lista);
    linea.className = "chat-fila-linea";
    linea.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:flex-start;";
    const nombre = elChat("strong", lista);
    nombre.textContent = contacto.nombre;
    const hora = elChat("time", lista);
    hora.dateTime = ultimo?.en ? new Date(ultimo.en).toISOString() : "";
    hora.textContent = horaListaChat(ultimo?.en || fechaAlertaMs(grupo.raiz?.data?.() || {}));
    hora.style.cssText = "flex-shrink:0;color:#8ea894;font-size:0.62rem;";
    linea.append(nombre, hora);
    const prev = elChat("small", lista);
    prev.className = "chat-fila-preview";
    prev.textContent = truncarTextoUi(resumenMensaje(ultimo) || "Sin mensajes", 56);
    prev.style.cssText = "color:#8ea894;font-size:0.72rem;";
    cuerpo.append(linea, prev);

    const badge = elChat("em", lista);
    badge.className = "chat-fila-badge";
    badge.setAttribute("aria-hidden", nNuevos ? "false" : "true");
    if (nNuevos > 0) {
      badge.hidden = false;
      badge.textContent = nNuevos > 99 ? "99+" : String(nNuevos);
      badge.title = nNuevos === 1 ? "1 mensaje nuevo" : `${nNuevos} mensajes nuevos`;
    } else {
      badge.hidden = true;
      badge.textContent = "";
    }

    const menu = armarBotonEliminarChat(grupo, est, { compacto: true });

    const abrir = () => {
      cerrarMenusChatAbiertos();
      abrirGrupoChat(grupo);
      actualizarBadgeVentanaChatsApp();
    };
    fila.addEventListener("click", (ev) => {
      if (ev.target.closest(".chat-menu-wrap")) return;
      abrir();
    });
    fila.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        abrir();
      }
    });

    fila.append(avatar, cuerpo, badge, menu);
    lista.appendChild(fila);
  }
  return lista;
}

function habilitarArrastreVentana(shell, asa, guardarPos) {
  let arrastrando = false;
  let ox = 0;
  let oy = 0;
  const enPuntero = (ev) => {
    if (ev.target.closest("button, input, textarea, a")) return;
    arrastrando = true;
    const rect = shell.getBoundingClientRect();
    ox = ev.clientX - rect.left;
    oy = ev.clientY - rect.top;
    shell.classList.add("is-dragging");
    ev.preventDefault();
  };
  const enMove = (ev) => {
    if (!arrastrando) return;
    const maxL = Math.max(8, window.innerWidth - shell.offsetWidth - 8);
    const maxT = Math.max(8, window.innerHeight - shell.offsetHeight - 8);
    const left = Math.min(maxL, Math.max(8, ev.clientX - ox));
    const top = Math.min(maxT, Math.max(8, ev.clientY - oy));
    shell.style.left = `${left}px`;
    shell.style.top = `${top}px`;
    shell.style.right = "auto";
    shell.style.bottom = "auto";
    if (typeof guardarPos === "function") guardarPos(left, top);
  };
  const enUp = () => {
    if (!arrastrando) return;
    arrastrando = false;
    shell.classList.remove("is-dragging");
  };
  asa.addEventListener("pointerdown", enPuntero);
  window.addEventListener("pointermove", enMove);
  window.addEventListener("pointerup", enUp);
  shell.__dragCleanup = () => {
    window.removeEventListener("pointermove", enMove);
    window.removeEventListener("pointerup", enUp);
  };
}

function avisosActuales() {
  const desdeAlertas = solicitudesVisibles(docsAlertas).filter((d) => {
    const data = d.data() || {};
    return !esCorreo(data, d.ref?.path || "") || esNotificacionChat(data);
  });
  const desdeChat = docsChat.filter((d) => {
    const data = d.data() || {};
    if (esNotificacionChat(data)) return true;
    // Protocolo: chats no leídos míos también van al cuadro de alertas.
    return esConversacionRaiz(data) && chatVisibleParaMi(data) && chatNoLeidoParaMi(data);
  });
  const porId = new Map();
  for (const snap of [...desdeAlertas, ...desdeChat]) porId.set(snap.id, snap);
  return [...porId.values()];
}

function asegurarVentanaListaChats() {
  let win = $("repdimar-chats-ventana");
  if (win) return win;
  win = document.createElement("section");
  win.id = "repdimar-chats-ventana";
  win.className = "chats-ventana";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-label", "Alertas y chats");
  win.hidden = true;
  win.innerHTML = `
    <header class="chats-ventana-head" data-asa="1">
      <strong>Alertas</strong>
      <span class="chats-ventana-cuenta" id="repdimar-chats-cuenta"></span>
      <button type="button" class="chats-ventana-min" id="repdimar-chats-min" aria-label="Minimizar" title="Minimizar">–</button>
      <button type="button" class="chats-ventana-cerrar" id="repdimar-chats-cerrar" aria-label="Cerrar" title="Cerrar">×</button>
    </header>
    <div class="chats-ventana-tabs" id="repdimar-chats-tabs">
      <button type="button" data-vista="notificacion" class="is-on">
        ${SVG_BOCINA}
        <span>Alertas</span>
        <em data-cuenta="notificacion" hidden></em>
      </button>
      <button type="button" data-vista="mail">
        ${SVG_CHAT_HOJA}
        <span>Chats</span>
        <em data-cuenta="mail" hidden></em>
      </button>
    </div>
    <div class="chats-ventana-body" id="repdimar-chats-body"></div>
    <footer class="chats-ventana-foot" id="repdimar-chats-foot"></footer>
  `;
  document.body.appendChild(win);
  const asa = win.querySelector("[data-asa]");
  if (asa) {
    habilitarArrastreVentana(win, asa, (left, top) => {
      chatsListaPos = { left, top };
    });
  }
  $("repdimar-chats-tabs")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-vista]");
    if (!btn) return;
    const quiereChat = btn.getAttribute("data-vista") === "mail";
    if (quiereChat) {
      vistaAlertas = "notificacion";
      void abrirListaChatsComoApp({ forzarLista: true }).finally(() => pintarVentanaListaChats());
      return;
    }
    vistaAlertas = "notificacion";
    chatsListaMin = false;
    setVentanaPrincipalChatsAbierta(false);
    pintarVentanaListaChats();
  });
  $("repdimar-chats-min")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    chatsListaMin = !chatsListaMin;
    pintarVentanaListaChats();
  });
  $("repdimar-chats-cerrar")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    setVentanaListaChatsAbierta(false);
  });
  asa?.addEventListener("click", () => {
    if (!chatsListaMin) return;
    chatsListaMin = false;
    pintarVentanaListaChats();
  });
  return win;
}

export function pintarVentanaListaChats() {
  cerrarUiAlertasAbiertas();
  const win = asegurarVentanaListaChats();
  if (win.hidden) return;
  if (chatsListaPos.left != null && chatsListaPos.top != null) {
    win.style.left = `${chatsListaPos.left}px`;
    win.style.top = `${chatsListaPos.top}px`;
    win.style.right = "auto";
    win.style.bottom = "auto";
  }
  win.classList.toggle("is-min", chatsListaMin);
  const avisos = avisosActuales().sort((a, b) => fechaAlertaMs(b.data()) - fechaAlertaMs(a.data()));
  const grupos = gruposChat(docsCorreoActuales());
  const body = $("repdimar-chats-body");
  const foot = $("repdimar-chats-foot");
  const cuenta = $("repdimar-chats-cuenta");
  const btnMin = $("repdimar-chats-min");
  const tabs = $("repdimar-chats-tabs");
  const noLeidas = contarAvisosSinLeer();
  const chatsSinLeer = contarChatsSinLeer();
  if (cuenta) cuenta.textContent = noLeidas > 0 ? String(noLeidas > 99 ? "99+" : noLeidas) : "";
  if (btnMin) {
    btnMin.textContent = chatsListaMin ? "□" : "–";
    btnMin.title = chatsListaMin ? "Restaurar" : "Minimizar";
    btnMin.setAttribute("aria-label", chatsListaMin ? "Restaurar" : "Minimizar");
  }
  const principalAbierta = chatAppActiva();
  tabs?.querySelectorAll("button[data-vista]").forEach((btn) => {
    const vista = btn.getAttribute("data-vista");
    btn.classList.toggle("is-on", vista === "mail" ? principalAbierta : !principalAbierta);
    const em = btn.querySelector("[data-cuenta]");
    if (!em) return;
    const n = vista === "mail" ? chatsSinLeer : noLeidas;
    em.hidden = n <= 0;
    em.textContent = n > 99 ? "99+" : String(n);
  });
  actualizarBadgeAlertas();
  if (chatsListaMin) {
    if (body) body.replaceChildren();
    setTexto(foot, avisos[0] ? truncarTextoUi(tituloAlerta(avisos[0].data() || {}), 28) : "Alertas");
    pintarVentanaPrincipalChats();
    return;
  }
  if (body) {
    body.replaceChildren();
    if (!avisos.length) {
      const vacio = document.createElement("p");
      vacio.className = "chats-ventana-vacio";
      vacio.textContent = "Sin notificaciones.";
      body.appendChild(vacio);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "chats-ventana-alertas";
      for (const snap of avisos) wrap.appendChild(armarNotificacion(snap, foot));
      body.appendChild(wrap);
    }
  }
  setTexto(foot, avisos.length === 1 ? "1 alerta" : `${avisos.length} alertas`);
  pintarVentanaPrincipalChats();
}

function textoCampoOperadorChat(data, claves) {
  const d = data || {};
  for (const clave of claves) {
    const valor = String(d[clave] ?? "").trim();
    if (valor) return valor;
  }
  return "";
}

function listarContactosParaNuevoChat(filtro = "") {
  const sesion = sesionChatEstricta();
  const out = [];
  const q = String(filtro || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const fuente = listaOperadoresChat.length
    ? listaOperadoresChat
    : [...new Map([...operadoresChat.values()].map((op) => [String(op.id || "").toLowerCase(), op])).values()];
  for (const op of fuente) {
    const id = String(op?.id || "").trim();
    if (!id) continue;
    if (coincideIdSesion(id, sesion)) continue;
    if (op.email && sesion.ids.has(String(op.email).toLowerCase())) continue;
    if (coincideNombreSesion(op.nombre, sesion)) continue;
    const nombre = String(op.nombre || id).trim();
    const email = String(op.email || "").trim().toLowerCase();
    const cedula = String(op.cedula || "").trim();
    const telefono = String(op.telefono || "").trim();
    const rol = String(op.rol || "").trim();
    const haystack = [nombre, email, id, cedula, telefono, rol]
      .join(" ")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (q && !haystack.includes(q)) continue;
    const presencia = op.presencia || estadoPresenciaOperadorChat(op.data || {}, id);
    out.push({
      id,
      nombre,
      email,
      cedula,
      telefono,
      rol,
      presencia,
      online: presencia === "online",
      fotoUrl: op.fotoUrl || fotosOperadorChat.get(id) || "",
      data: op.data || {},
    });
  }
  out.sort((a, b) => {
    const pa = ordenPresenciaChatValor(a.presencia);
    const pb = ordenPresenciaChatValor(b.presencia);
    if (pa !== pb) return pa - pb;
    return a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
  });
  return out;
}

function grupoExistenteConContacto(contacto) {
  const idBusca = String(contacto?.id || "")
    .trim()
    .toLowerCase();
  const nomBusca = normalizarParticipanteChat(contacto?.nombre || "");
  for (const grupo of gruposChat(docsCorreoActuales())) {
    const c = contactoDelChat(grupo);
    if (idBusca && String(c.id || "").toLowerCase() === idBusca) return grupo;
    if (nomBusca && normalizarParticipanteChat(c.nombre) === nomBusca) return grupo;
    const data = grupo.raiz?.data?.() || {};
    if (
      idBusca &&
      [data.paraId, data.paraDocumento, data.deId, data.deDocumento]
        .map((v) => String(v || "").toLowerCase())
        .includes(idBusca)
    ) {
      return grupo;
    }
  }
  return null;
}

function abrirGrupoChat(grupo) {
  if (!grupo?.clave) return;
  // Si la ventana está minimizada, primero maximizar.
  if (chatsPrincipalMin) maximizarVentanaPrincipalChats();
  // Si estamos en panel, la conversación debe abrir exactamente donde quedó la lista.
  const principalRect = (() => {
    const principal = $("repdimar-chats-principal");
    if (!principal || principal.hidden) return null;
    try {
      const r = principal.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return null;
      return r;
    } catch {
      return null;
    }
  })();
  if (chatAppModoPanel && principalRect) {
    chatPhonePos = { left: Math.round(principalRect.left), top: Math.round(principalRect.top) };
    chatPhoneSize = { width: Math.round(principalRect.width), height: Math.round(principalRect.height) };
  }
  chatAbiertoId = grupo.clave;
  const cache = leerCacheChat();
  chatBorrador = String(cache.borrador?.[grupo.clave] || "");
  chatEmojiAbierto = false;
  chatPhoneMin = false;
  limpiarArchivoChat();
  firmaChatPintada = "";
  vistaContactosNuevoChat = false;
  guardarCacheChat({ abiertoId: grupo.clave });
  persistirGruposEnCache([grupo]);
  void marcarConversacionLeidaParaMi(idCorreoDeGrupo(grupo));
  const principal = $("repdimar-chats-principal");
  if (principal && chatAppActiva()) principal.hidden = true;
  pintarVentanaPrincipalChats();
  pintarTelefonoChat();
}

async function crearOAbrirChatConContacto(contacto, est = null) {
  if (!contacto?.id) throw new Error("Selecciona una persona válida.");
  if (creandoChatNuevo) return null;
  const existente = grupoExistenteConContacto(contacto);
  if (existente) {
    abrirGrupoChat(existente);
    setTexto(est, `Chat con ${contacto.nombre} abierto.`);
    return existente;
  }

  creandoChatNuevo = true;
  setTexto(est, `Creando chat con ${contacto.nombre}…`);
  try {
    const yo = identidadRemitenteChat();
    if (!yo.id) throw new Error("No se pudo identificar tu sesión para crear el chat.");
    const ahora = Timestamp.now();
    const leidaPor = idsMarcadoresSesion();
    const conv = {
      tipo: "conversacion",
      clase: "conversacion",
      deId: yo.id,
      deDocumento: yo.documento || yo.id,
      deNombre: yo.nombre,
      deEmail: yo.email || "",
      paraId: contacto.id,
      paraDocumento: contacto.id,
      paraNombre: contacto.nombre,
      paraEmail: contacto.email || "",
      paraRoles: [],
      leidaPor,
      leida: false,
      estado: "nuevo",
      creadoEn: ahora,
      actualizadoEn: ahora,
      ultimoMensaje: "",
      ultimoDeId: yo.id,
      ultimoDeNombre: yo.nombre,
    };
    const creado = await addDoc(collection(db, COLECCION_CHAT), conv);
    const snap = await getDoc(doc(db, COLECCION_CHAT, creado.id));
    if (snap.exists()) {
      docsChat = [snap, ...docsChat.filter((d) => d.id !== snap.id)];
    }
    const grupo = {
      clave: `correo:${String(creado.id).toLowerCase()}`,
      nombre: contacto.nombre,
      snaps: snap.exists() ? [snap] : [],
      rutas: snap.exists() && snap.ref?.path ? [snap.ref.path] : [`${COLECCION_CHAT}/${creado.id}`],
      correoDocId: creado.id,
      mensajes: [],
      raiz: snap.exists() ? snap : null,
    };
    persistirGruposEnCache([grupo]);
    abrirGrupoChat(grupo);
    setTexto(est, `Chat con ${contacto.nombre} creado.`);
    return grupo;
  } finally {
    creandoChatNuevo = false;
  }
}

function esImgChat(el) {
  return !!el && typeof el === "object" && String(el.tagName || "").toLowerCase() === "img";
}

function pintarFotoListaOperarioChat(img, contacto, iconoEl = null) {
  // No usar instanceof: en Document PiP el HTMLImageElement es de otro realm.
  if (!esImgChat(img)) return;
  const nombre = contacto?.nombre || contacto?.id || "Perfil";
  img.alt = nombre;
  img.referrerPolicy = "no-referrer";
  img.decoding = "async";
  img.loading = "eager";
  const mostrarIcono = () => {
    img.hidden = true;
    img.style.display = "none";
    img.removeAttribute("src");
    if (iconoEl) {
      iconoEl.hidden = false;
      iconoEl.style.display = "";
    }
  };
  const mostrarFoto = (url) => {
    if (!url) {
      mostrarIcono();
      return;
    }
    img.onerror = () => {
      img.onerror = null;
      mostrarIcono();
    };
    img.hidden = false;
    img.style.display = "block";
    if (iconoEl) {
      iconoEl.hidden = true;
      iconoEl.style.display = "none";
    }
    img.src = url;
  };
  mostrarIcono();
  void resolverFotoOperadorChat(contacto?.id, contacto?.fotoUrl || urlFotoDesdeDataOperador(contacto?.data))
    .then((url) => {
      if (!img.isConnected) return;
      mostrarFoto(url);
    })
    .catch(() => {
      if (img.isConnected) mostrarIcono();
    });
}

function tituloGrupoPresenciaChat(estado) {
  if (estado === "online") return "Conectados";
  if (estado === "ocupado") return "Ocupados";
  return "Desconectados";
}

function armarFilaContactoNuevoChat(contacto, est, lista) {
  const fila = elChat("article", lista);
  fila.className = "chat-contacto-fila";
  fila.dataset.card = `op:${contacto.id}`;
  fila.tabIndex = 0;
  fila.setAttribute("role", "button");
  const estado = presenciaDeContactoChat(contacto);
  fila.setAttribute(
    "aria-label",
    `${etiquetaPresenciaChat(estado)}. Iniciar chat con ${contacto.nombre}`
  );
  fila.style.cssText = "display:flex;align-items:center;gap:10px;overflow:visible;";

  const avatarWrap = armarAvatarConAuraChat(contacto, lista);

  const datos = elChat("div", lista);
  datos.className = "chat-contacto-datos";
  const titulo = elChat("strong", lista);
  titulo.textContent = contacto.nombre;
  datos.appendChild(titulo);

  const partes = [
    ["ID", contacto.id],
    ["Rol", contacto.rol],
    ["Estado", etiquetaPresenciaChat(estado)],
  ];
  for (const [etiqueta, valor] of partes) {
    if (!valor) continue;
    const span = elChat("span", lista);
    span.textContent = `${etiqueta}: ${valor}`;
    if (etiqueta === "Estado") span.style.color = colorPresenciaChat(estado);
    datos.appendChild(span);
  }

  const accion = elChat("small", lista);
  accion.className = "chat-contacto-accion";
  accion.textContent = "Chatear";

  const abrir = () => {
    void crearOAbrirChatConContacto(contacto, est).catch((e) => {
      setTexto(est, e?.message || "No se pudo crear el chat.");
    });
  };
  fila.addEventListener("click", abrir);
  fila.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      abrir();
    }
  });
  fila.append(avatarWrap, datos, accion);
  return fila;
}

function armarListaContactosNuevoChat(contactos, est) {
  const lista = elChat("div");
  lista.className = "chat-contactos-lista";
  if (!contactos.length) {
    const vacio = elChat("p", lista);
    vacio.className = "chat-contactos-vacia";
    vacio.textContent = "No hay operarios para chatear.";
    lista.appendChild(vacio);
    return lista;
  }
  let grupoActual = "";
  for (const contacto of contactos) {
    const estado = presenciaDeContactoChat(contacto);
    if (estado !== grupoActual) {
      grupoActual = estado;
      lista.appendChild(armarCabeceraGrupoPresenciaChat(estado, lista));
    }
    lista.appendChild(armarFilaContactoNuevoChat(contacto, est, lista));
  }
  return lista;
}

function cablearMinimizarVentanaPrincipalChats(win) {
  if (!win || win.dataset?.minCableado === "1") return;
  let btnMin = win.querySelector("#repdimar-chats-principal-min");
  if (!btnMin) {
    const head = win.querySelector(".chat-principal-head");
    const cerrar = win.querySelector("#repdimar-chats-principal-cerrar");
    if (!head) return;
    btnMin = win.ownerDocument.createElement("button");
    btnMin.type = "button";
    btnMin.id = "repdimar-chats-principal-min";
    btnMin.className = "chats-ventana-min";
    btnMin.innerHTML = SVG_MINIMIZAR;
    btnMin.title = "Minimizar";
    btnMin.setAttribute("aria-label", "Minimizar");
    btnMin.setAttribute("data-modo", "minimizar");
    if (cerrar && cerrar.parentElement === head) head.insertBefore(btnMin, cerrar);
    else head.appendChild(btnMin);
  }
  btnMin.hidden = false;
  btnMin.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (chatsPrincipalMin) maximizarVentanaPrincipalChats();
    else minimizarVentanaPrincipalChats();
  });
  win.querySelector("[data-asa]")?.addEventListener("click", (ev) => {
    if (!chatsPrincipalMin) return;
    if (ev.target.closest("button, input, a")) return;
    maximizarVentanaPrincipalChats();
  });
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  win.dataset.minCableado = "1";
}

function asegurarBotonPopupChats(win) {
  if (!win) return;
  let btn = win.querySelector("#repdimar-chats-popup-modo");
  if (!btn) {
    const head = win.querySelector(".chat-principal-head");
    const btnMin = win.querySelector("#repdimar-chats-principal-min");
    if (!head) return;
    btn = win.ownerDocument.createElement("button");
    btn.type = "button";
    btn.id = "repdimar-chats-popup-modo";
    btn.className = "chat-popup-btn";
    btn.innerHTML = SVG_POPUP_SALIR;
    btn.title = "Abrir como ventana emergente";
    btn.setAttribute("aria-label", "Abrir como ventana emergente");
    if (btnMin) head.insertBefore(btn, btnMin);
    else head.appendChild(btn);
  }
  if (btn.dataset.popupCableado !== "1") {
    const alClickPopup = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void alternarModoPopupChats();
    };
    // capture: el arrastre del header no debe comerse el click.
    btn.addEventListener("pointerdown", (ev) => ev.stopPropagation(), true);
    btn.addEventListener("click", alClickPopup, true);
    btn.dataset.popupCableado = "1";
  }
  actualizarBotonPopupChats(win);
}

function sincronizarControlesEstadoLista(win) {
  if (!win) return;
  const status = win.querySelector(".chat-phone-status-lista");
  if (!status) return;
  let acciones = status.querySelector(".chat-phone-status-lista-actions");
  if (!acciones) {
    acciones = win.ownerDocument.createElement("span");
    acciones.className = "chat-phone-status-lista-actions";
    status.appendChild(acciones);
  }
  const btnMin = win.querySelector("#repdimar-chats-principal-min");
  const btnCerrar = win.querySelector("#repdimar-chats-principal-cerrar");
  if (btnMin) acciones.appendChild(btnMin);
  if (btnCerrar) acciones.appendChild(btnCerrar);
  // Si aún existe el icono decorativo viejo, ocultarlo.
  const iconosViejos = status.querySelector(".chat-phone-status-icons");
  if (iconosViejos) iconosViejos.remove();
}

/** Envuelve la lista de chats con el mismo marco de teléfono que la conversación. */
function envolverPrincipalEnEstiloTelefono(win) {
  if (!win) return;
  if (win.querySelector(":scope > .chat-phone")) {
    win.classList.add("is-phone-shell");
    sincronizarControlesEstadoLista(win);
    return;
  }
  const doc = win.ownerDocument;
  const phone = doc.createElement("div");
  phone.className = "chat-phone";
  const bezel = doc.createElement("div");
  bezel.className = "chat-phone-bezel";
  const notch = doc.createElement("div");
  notch.className = "chat-phone-notch";
  notch.setAttribute("aria-hidden", "true");
  const status = doc.createElement("div");
  status.className = "chat-phone-status chat-phone-status-lista";
  status.innerHTML = `<span>${horaEstadoTelefono()}</span><span class="chat-phone-status-lista-actions"></span>`;
  const home = doc.createElement("div");
  home.className = "chat-phone-home";
  home.setAttribute("aria-hidden", "true");
  const hijos = [...win.childNodes];
  bezel.append(notch, status);
  for (const nodo of hijos) bezel.appendChild(nodo);
  bezel.appendChild(home);
  phone.appendChild(bezel);
  win.appendChild(phone);
  win.classList.add("is-phone-shell");
  sincronizarControlesEstadoLista(win);
}

function asegurarVentanaPrincipalChats() {
  let win = $("repdimar-chats-principal");
  if (win) {
    envolverPrincipalEnEstiloTelefono(win);
    cablearMinimizarVentanaPrincipalChats(win);
    asegurarBotonPopupChats(win);
    if (chatAppModoPanel) cablearArrastrePanelChats(win);
    return win;
  }
  const hostDoc = docUiChat();
  win = hostDoc.createElement("section");
  win.id = "repdimar-chats-principal";
  win.className = "chat-principal is-phone-shell";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-label", "Ventana principal de chats");
  win.hidden = true;
  win.innerHTML = `
    <div class="chat-phone">
      <div class="chat-phone-bezel">
        <div class="chat-phone-notch" aria-hidden="true"></div>
        <div class="chat-phone-status chat-phone-status-lista"><span>${horaEstadoTelefono()}</span><span class="chat-phone-status-lista-actions"><button type="button" class="chats-ventana-min" id="repdimar-chats-principal-min" aria-label="Minimizar" title="Minimizar">${SVG_MINIMIZAR}</button><button type="button" class="chats-ventana-cerrar" id="repdimar-chats-principal-cerrar" aria-label="Cerrar" title="Cerrar">×</button></span></div>
        <header class="chat-principal-head" data-asa="1">
          <strong id="repdimar-chats-principal-titulo">Chats</strong>
          <span class="chats-ventana-cuenta" id="repdimar-chats-principal-cuenta"></span>
          <button type="button" class="chat-notif-btn" id="repdimar-chats-notif-escritorio" aria-label="Notificaciones de escritorio" title="Activar notificaciones de escritorio">${SVG_CAMPANA}</button>
          <button type="button" class="chat-nuevo-btn" id="repdimar-chats-nuevo" aria-label="Nuevo chat" title="Nuevo chat">${SVG_CHAT_NUEVO}</button>
          <button type="button" class="chat-popup-btn" id="repdimar-chats-popup-modo" aria-label="Abrir como ventana emergente" title="Abrir como ventana emergente">${SVG_POPUP_SALIR}</button>
        </header>
        <div class="chat-principal-buscar">
          <input type="search" id="repdimar-chats-principal-buscar" placeholder="Buscar chat reciente" autocomplete="off" />
        </div>
        <div class="chat-principal-body" id="repdimar-chats-principal-body"></div>
        <footer class="chats-ventana-foot" id="repdimar-chats-principal-foot"></footer>
        <div class="chat-phone-home" aria-hidden="true"></div>
      </div>
    </div>
  `;
  hostDoc.body.appendChild(win);
  $("repdimar-chats-principal-cerrar")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    vistaContactosNuevoChat = false;
    setVentanaPrincipalChatsAbierta(false);
  });
  $("repdimar-chats-notif-escritorio")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    void alternarNotificacionEscritorioChats();
  });
  const btnPopupNuevo = $("repdimar-chats-popup-modo");
  if (btnPopupNuevo) {
    btnPopupNuevo.addEventListener("pointerdown", (ev) => ev.stopPropagation(), true);
    btnPopupNuevo.addEventListener(
      "click",
      (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void alternarModoPopupChats();
      },
      true
    );
    btnPopupNuevo.dataset.popupCableado = "1";
  }
  sincronizarControlesEstadoLista(win);
  cablearMinimizarVentanaPrincipalChats(win);
  if (chatAppModoPanel) cablearArrastrePanelChats(win);
  actualizarBotonPopupChats(win);
  $("repdimar-chats-nuevo")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (chatsPrincipalMin) maximizarVentanaPrincipalChats();
    vistaContactosNuevoChat = !vistaContactosNuevoChat;
    const buscar = $("repdimar-chats-principal-buscar");
    if (buscar instanceof HTMLInputElement) buscar.value = "";
    pintarVentanaPrincipalChats();
    if (vistaContactosNuevoChat) {
      void asegurarOperadoresChatListos()
        .then(() => {
          if (vistaContactosNuevoChat) pintarVentanaPrincipalChats();
        })
        .catch((e) => {
          setTexto($("repdimar-chats-principal-foot"), e?.message || "No se pudieron cargar operarios.");
        });
    }
  });
  $("repdimar-chats-principal-buscar")?.addEventListener("input", () => {
    pintarVentanaPrincipalChats();
  });
  return win;
}

function redimensionarAppChats(minimizada) {
  if (!chatAppActiva()) return;
  if (chatAppModoPanel) {
    // aplicarTamanoCssPanelChats ya guarda left/top/bottom anclados abajo.
    aplicarTamanoCssPanelChats(Boolean(minimizada));
    return;
  }
  if (!esPopupExternoChats()) return;
  try {
    const ui = leerChatsUi();
    const actual = leerPosicionActualAppChats();
    // Min/max: el borde inferior de la ventana actual se queda fijo → abre hacia arriba.
    let left = Number.isFinite(actual?.left) ? actual.left : null;
    let bottom = Number.isFinite(actual?.bottom) ? actual.bottom : null;
    if (!Number.isFinite(left) || !Number.isFinite(bottom)) {
      const ancla = resolverAnclaPosicionChats(null, ui);
      if (!Number.isFinite(left)) left = ancla.left;
      if (!Number.isFinite(bottom)) bottom = ancla.bottom;
    }

    if (minimizada && actual && actual.height >= 120) {
      left = actual.left;
      bottom = actual.bottom;
      guardarChatsUi({
        width: Math.max(300, Number(actual.width) || Number(ui.width) || anchoObjetivoAppChats()),
        height: Math.max(alturaObjetivoAppChats(), actual.height || alturaObjetivoAppChats()),
        left,
        top: actual.top,
        bottom,
        anchorBottom: true,
        tamanoForzadoV8: true,
      });
    }

    const uiNow = leerChatsUi();
    const hObj = alturaObjetivoAppChats();
    const minW = minimizada ? 240 : 300;
    const maxW = Math.max(minW, Math.floor(window.innerWidth * 0.92));
    const w = Math.min(maxW, Math.max(minW, Number(uiNow.width) || anchoObjetivoAppChats()));
    const h = minimizada ? CHATS_APP_ALTURA_MIN : Math.max(hObj, Number(uiNow.height) || hObj);
    const colocada = moverYRedimensionarAppChats(left, bottom, w, h);
    if (colocada) {
      guardarChatsUi({
        left: colocada.left,
        top: colocada.top,
        bottom: colocada.bottom,
        width: w,
        height: h,
        principalMin: Boolean(minimizada),
        anchorBottom: true,
        tamanoForzadoV8: true,
      });
    }
  } catch {
    /* ignore */
  }
}

/** Minimizado = siempre la pantalla inicial de Chats (lista), nunca conversación ni «Nuevo chat». */
function volverPantallaInicialChatsMinimizada() {
  vistaContactosNuevoChat = false;
  chatPhoneMin = false;
  chatEmojiAbierto = false;
  // Cierra la conversación abierta pero conserva el id en caché por si luego la reabre.
  const phone = $("repdimar-chat-phone");
  if (phone) {
    if (typeof phone.__chatDragCleanup === "function") phone.__chatDragCleanup();
    phone.remove();
  }
  firmaChatPintada = "";
  const principal = $("repdimar-chats-principal");
  if (principal && chatAppActiva()) {
    principal.hidden = false;
    if (principal.parentElement !== chatAppWin.document.body) {
      chatAppWin.document.body.appendChild(principal);
    }
  }
}

function botonMinMaxDeVentanaPrincipal(win) {
  const root = win || $("repdimar-chats-principal");
  if (!root) return null;
  return root.querySelector("#repdimar-chats-principal-min") || root.querySelector(".chats-ventana-min");
}

/** Fuente de verdad: solo la preferencia en memoria/localStorage. */
function estaChatsPrincipalMinimizada() {
  return Boolean(chatsPrincipalMin);
}

function sincronizarEstadoMinimizadoChats() {
  return Boolean(chatsPrincipalMin);
}

function actualizarBotonMinMaxVentanaPrincipalChats(winEl) {
  const win = winEl || $("repdimar-chats-principal");
  const btnMin = botonMinMaxDeVentanaPrincipal(win);
  if (!btnMin) return;
  const minimizada = Boolean(chatsPrincipalMin);
  btnMin.hidden = false;
  btnMin.classList.toggle("is-maximizar", minimizada);
  btnMin.classList.toggle("is-minimizar", !minimizada);
  btnMin.innerHTML = minimizada ? SVG_MAXIMIZAR : SVG_MINIMIZAR;
  btnMin.title = minimizada ? "Maximizar" : "Minimizar";
  btnMin.setAttribute("aria-label", minimizada ? "Maximizar" : "Minimizar");
  btnMin.setAttribute("data-modo", minimizada ? "maximizar" : "minimizar");
  if (win) win.classList.toggle("is-min", minimizada);
  try {
    if (chatAppActiva()) {
      chatAppWin.document.body?.classList.toggle("is-chats-min", minimizada);
      chatAppWin.document.documentElement?.classList.toggle("is-chats-min", minimizada);
    }
  } catch {
    /* ignore */
  }
}

function minimizarVentanaPrincipalChats() {
  setChatsPrincipalMin(true);
  aplicarMinimizadoVentanaPrincipalChats();
}

function maximizarVentanaPrincipalChats() {
  setChatsPrincipalMin(false);
  aplicarMinimizadoVentanaPrincipalChats();
}

function aplicarMinimizadoVentanaPrincipalChats() {
  const win = $("repdimar-chats-principal");
  if (!win) return;
  const minimizada = Boolean(chatsPrincipalMin);
  if (minimizada) volverPantallaInicialChatsMinimizada();
  win.hidden = false;
  win.classList.toggle("is-min", minimizada);
  try {
    if (chatAppActiva()) {
      chatAppWin.document.body?.classList.toggle("is-chats-min", minimizada);
      chatAppWin.document.documentElement?.classList.toggle("is-chats-min", minimizada);
    }
  } catch {
    /* ignore */
  }
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  const titulo = win.querySelector("#repdimar-chats-principal-titulo");
  if (titulo && minimizada) titulo.textContent = "Chats";
  actualizarBotonNotifEscritorioChats();
  redimensionarAppChats(minimizada);
  pintarVentanaPrincipalChats();
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  try {
    if (chatAppActiva()) chatAppWin.document.title = "REPDIMAR Chats";
  } catch {
    /* ignore */
  }
}

function leerPreferenciaNotifEscritorio() {
  try {
    const raw = localStorage.getItem(LS_NOTIF_ESCRITORIO);
    if (raw === "0" || raw === "off" || raw === "false") return false;
    if (raw === "1" || raw === "on" || raw === "true") return true;
  } catch {
    /* ignore */
  }
  // Por defecto activas (si el navegador lo permite).
  return true;
}

function guardarPreferenciaNotifEscritorio(activa) {
  try {
    localStorage.setItem(LS_NOTIF_ESCRITORIO, activa ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function notificacionesEscritorioActivas() {
  return leerPreferenciaNotifEscritorio() && puedeMostrarNotificacionEscritorio();
}

async function alternarNotificacionEscritorioChats() {
  const foot = $("repdimar-chats-principal-foot");
  const permActual = estadoPermisoNotificacionEscritorio();
  if (permActual === "unsupported") {
    guardarPreferenciaNotifEscritorio(false);
    actualizarBotonNotifEscritorioChats();
    setTexto(foot, "Este navegador no admite notificaciones.");
    return;
  }

  // Si ya están activas en app + permiso → silenciar.
  if (notificacionesEscritorioActivas()) {
    guardarPreferenciaNotifEscritorio(false);
    actualizarBotonNotifEscritorioChats();
    setTexto(foot, "Notificaciones silenciadas.");
    return;
  }

  // Activar: pedir permiso si hace falta.
  guardarPreferenciaNotifEscritorio(true);
  const perm = await solicitarPermisoNotificacionEscritorio();
  actualizarBotonNotifEscritorioChats();
  if (perm === "granted") setTexto(foot, "Notificaciones de escritorio activadas.");
  else if (perm === "denied") {
    guardarPreferenciaNotifEscritorio(false);
    actualizarBotonNotifEscritorioChats();
    setTexto(foot, "Permiso denegado. Actívalo en el navegador.");
  } else setTexto(foot, "Permiso de notificaciones pendiente.");
}

function actualizarBotonNotifEscritorioChats() {
  const btn = $("repdimar-chats-notif-escritorio");
  if (!btn) return;
  const perm = estadoPermisoNotificacionEscritorio();
  const prefOn = leerPreferenciaNotifEscritorio();
  const activas = prefOn && perm === "granted";
  const bloqueadas = perm === "denied" || perm === "unsupported";
  btn.hidden = false;
  btn.classList.toggle("is-on", activas);
  btn.classList.toggle("is-muted", !activas);
  btn.classList.toggle("is-off", bloqueadas);
  btn.innerHTML = activas ? SVG_CAMPANA : SVG_CAMPANA_SILENCIO;
  if (activas) {
    btn.title = "Silenciar notificaciones de escritorio";
    btn.setAttribute("aria-label", "Silenciar notificaciones de escritorio");
  } else if (perm === "denied") {
    btn.title = "Notificaciones bloqueadas en el navegador";
    btn.setAttribute("aria-label", "Notificaciones bloqueadas");
  } else if (perm === "unsupported") {
    btn.title = "Este navegador no admite notificaciones";
    btn.setAttribute("aria-label", "Notificaciones no admitidas");
  } else {
    btn.title = "Activar notificaciones de escritorio";
    btn.setAttribute("aria-label", "Activar notificaciones de escritorio");
  }
}

export function pintarVentanaPrincipalChats() {
  cerrarUiAlertasAbiertas();
  const win = asegurarVentanaPrincipalChats();
  if (!chatAppActiva()) {
    win.hidden = true;
    win.classList.remove("is-app", "is-panel", "is-min");
    if (win.parentElement !== document.body) {
      try {
        document.body.appendChild(win);
      } catch {
        /* ignore */
      }
    }
    return;
  }
  if (win.hidden) return;
  const minimizada = sincronizarEstadoMinimizadoChats();
  win.classList.add("is-app");
  win.classList.toggle("is-panel", chatAppModoPanel);
  win.classList.toggle("is-min", minimizada);
  if (chatAppModoPanel) {
    aplicarTamanoCssPanelChats(minimizada);
  } else {
    win.classList.remove("is-panel");
    win.style.left = "";
    win.style.top = "";
    win.style.right = "";
    win.style.bottom = "";
    win.style.removeProperty("width");
    win.style.removeProperty("height");
  }
  asegurarBotonPopupChats(win);
  const host = hostAppChats();
  if (win.parentElement !== host) {
    host.appendChild(win);
  }
  const filtro = String($("repdimar-chats-principal-buscar")?.value || "")
    .trim()
    .toLowerCase();
  const body = $("repdimar-chats-principal-body");
  const foot = $("repdimar-chats-principal-foot");
  const cuenta = $("repdimar-chats-principal-cuenta");
  const titulo = $("repdimar-chats-principal-titulo");
  const buscar = $("repdimar-chats-principal-buscar");
  const btnNuevo = $("repdimar-chats-nuevo");
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  actualizarBotonNotifEscritorioChats();
  const chatsSinLeer = contarChatsSinLeer();
  if (minimizada) {
    // Forzar pantalla inicial aunque el estado interno diga otra cosa.
    vistaContactosNuevoChat = false;
    if (titulo) titulo.textContent = "Chats";
    if (body) body.replaceChildren();
    pintarBurbujaCuentaChats(
      cuenta,
      chatsSinLeer,
      chatsSinLeer === 1 ? "1 chat con mensajes nuevos" : `${chatsSinLeer} chats con mensajes nuevos`
    );
    setTexto(foot, chatsSinLeer > 0 ? `${chatsSinLeer} sin leer` : "Chats");
    actualizarBotonMinMaxVentanaPrincipalChats(win);
    actualizarBadgeVentanaChatsApp();
    return;
  }
  if (btnNuevo) {
    btnNuevo.classList.toggle("is-on", vistaContactosNuevoChat);
    btnNuevo.title = vistaContactosNuevoChat ? "Volver a chats" : "Nuevo chat";
    btnNuevo.setAttribute("aria-label", vistaContactosNuevoChat ? "Volver a chats" : "Nuevo chat");
  }
  if (titulo) titulo.textContent = vistaContactosNuevoChat ? "Nuevo chat" : "Chats";
  if (buscar instanceof HTMLInputElement) {
    buscar.placeholder = vistaContactosNuevoChat ? "Buscar persona" : "Buscar chat reciente";
  }

  if (vistaContactosNuevoChat) {
    const contactos = listarContactosParaNuevoChat(filtro);
    pintarBurbujaCuentaChats(cuenta, 0);
    if (body) {
      try {
        body.replaceChildren();
        if (!contactos.length && !listaOperadoresChat.length) {
          const cargando = elChat("p", body);
          cargando.className = "chat-contactos-vacia";
          cargando.textContent = "Cargando operarios…";
          body.append(cargando);
        } else {
          body.append(armarListaContactosNuevoChat(contactos, foot));
        }
      } catch (e) {
        console.error("pintar contactos chat:", e);
        setTexto(foot, e?.message || "No se pudo pintar el listado.");
      }
    }
    setTexto(
      foot,
      !listaOperadoresChat.length
        ? "Cargando operarios…"
        : contactos.length === 1
          ? "1 operario"
          : `${contactos.length} operarios`
    );
    return;
  }

  const grupos = gruposChat(docsCorreoActuales());
  const recientes = grupos.filter(
    (g) =>
      !filtro ||
      g.nombre.toLowerCase().includes(filtro) ||
      resumenMensaje(g.mensajes[g.mensajes.length - 1]).toLowerCase().includes(filtro)
  );
  pintarBurbujaCuentaChats(
    cuenta,
    chatsSinLeer,
    chatsSinLeer === 1 ? "1 chat con mensajes nuevos" : `${chatsSinLeer} chats con mensajes nuevos`
  );
  if (body) {
    try {
      body.replaceChildren();
      if (!recientes.length) {
        const vacio = elChat("p", body);
        vacio.className = "chats-ventana-vacio";
        vacio.textContent = filtro ? "Sin coincidencias." : "Sin chats recientes.";
        body.appendChild(vacio);
      } else {
        body.append(armarListaChats(recientes));
      }
    } catch (e) {
      console.error("pintar recientes chat:", e);
      setTexto(foot, e?.message || "No se pudo pintar el listado.");
    }
  }
  setTexto(
    foot,
    chatsSinLeer > 0
      ? `${recientes.length} chats · ${chatsSinLeer} sin leer`
      : recientes.length === 1
        ? "1 chat reciente"
        : `${recientes.length} chats recientes`
  );
  actualizarBadgeVentanaChatsApp();
}

async function abrirListaChatsComoApp(opts = {}) {
  const forzarLista = Boolean(opts?.forzarLista);
  // Al abrir el listado de chats, cerrar cualquier UI de alertas abierta.
  cerrarUiAlertasAbiertas();
  const app = await asegurarAppChats(true);
  if (!app) return;
  setChatsPrincipalOpen(true);
  chatPhoneMin = false;
  if (forzarLista) {
    // Pestaña Chats: siempre mostrar el listado, no reabrir conversación cacheada.
    const phone = $("repdimar-chat-phone");
    if (phone) {
      if (typeof phone.__chatDragCleanup === "function") phone.__chatDragCleanup();
      phone.remove();
    }
  }
  setVentanaPrincipalChatsAbierta(true);
  mostrarListaEnAppChats();
  const win = $("repdimar-chats-principal");
  if (win) win.hidden = false;
  if (estaChatsPrincipalMinimizada() && win) win.classList.add("is-min");
  restaurarPosicionAppChatsConReintentos();
  pintarVentanaPrincipalChats();
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  actualizarBotonNotifEscritorioChats();
  // Si hay conversación en caché y no está minimizado → abrir en estilo teléfono.
  if (!forzarLista && chatAbiertoId && !estaChatsPrincipalMinimizada()) {
    if (win) win.hidden = true;
    pintarTelefonoChat();
  }
  void asegurarOperadoresChatListos().catch((e) => {
    console.warn("precarga operarios chat:", e);
  });
  try {
    app.focus();
  } catch {
    /* ignore */
  }
}

export function setVentanaPrincipalChatsAbierta(abierto) {
  const win = asegurarVentanaPrincipalChats();
  if (!abierto) {
    setChatsPrincipalOpen(false);
    win.hidden = true;
    win.classList.remove("is-app", "is-panel", "is-min");
    // No borrar preferencia minimizado: al reabrir debe verse Maximizar si sigue min.
    cerrarAppChats();
    const tabs = document.getElementById("repdimar-chats-tabs");
    tabs?.querySelectorAll("button[data-vista]").forEach((btn) => {
      btn.classList.toggle("is-on", btn.getAttribute("data-vista") === "notificacion");
    });
    return;
  }
  if (!chatAppActiva()) {
    setChatsPrincipalOpen(false);
    win.hidden = true;
    return;
  }
  setChatsPrincipalOpen(true);
  cerrarUiAlertasAbiertas();
  chatsPrincipalMin = Boolean(leerChatsUi().principalMin);
  if (!chatAppModoPanel) sincronizarMinConTamanoAppChats();
  win.hidden = false;
  win.classList.add("is-app");
  win.classList.toggle("is-panel", chatAppModoPanel);
  win.classList.toggle("is-min", chatsPrincipalMin);
  hostAppChats().appendChild(win);
  if (chatAppModoPanel) aplicarTamanoCssPanelChats(chatsPrincipalMin);
  else restaurarPosicionAppChatsConReintentos();
  actualizarBotonMinMaxVentanaPrincipalChats(win);
  pintarVentanaPrincipalChats();
  actualizarBotonMinMaxVentanaPrincipalChats(win);
}

export function setVentanaListaChatsAbierta(abierto) {
  const win = asegurarVentanaListaChats();
  if (!abierto) {
    win.hidden = true;
    chatsListaMin = false;
    return;
  }
  cerrarUiAlertasAbiertas();
  win.hidden = false;
  chatsListaMin = false;
  if (!vistaAlertas) vistaAlertas = "notificacion";
  pintarVentanaListaChats();
}

export function toggleVentanaListaChats() {
  const win = asegurarVentanaListaChats();
  if (win.hidden) {
    setVentanaListaChatsAbierta(true);
    return;
  }
  if (chatsListaMin) {
    chatsListaMin = false;
    pintarVentanaListaChats();
    return;
  }
  setVentanaListaChatsAbierta(false);
}

function habilitarArrastreTelefono(shell, asa) {
  let arrastrando = false;
  let ox = 0;
  let oy = 0;
  const enPuntero = (ev) => {
    if (ev.target.closest("button, input, textarea, a")) return;
    arrastrando = true;
    const rect = shell.getBoundingClientRect();
    ox = ev.clientX - rect.left;
    oy = ev.clientY - rect.top;
    shell.classList.add("is-dragging");
    ev.preventDefault();
  };
  const enMove = (ev) => {
    if (!arrastrando) return;
    const maxL = Math.max(8, window.innerWidth - shell.offsetWidth - 8);
    const maxT = Math.max(8, window.innerHeight - shell.offsetHeight - 8);
    const left = Math.min(maxL, Math.max(8, ev.clientX - ox));
    const top = Math.min(maxT, Math.max(8, ev.clientY - oy));
    shell.style.left = `${left}px`;
    shell.style.top = `${top}px`;
    shell.style.right = "auto";
    shell.style.bottom = "auto";
    chatPhonePos = { left, top };
    guardarCacheChat({ pos: chatPhonePos });
  };
  const enUp = () => {
    if (!arrastrando) return;
    arrastrando = false;
    shell.classList.remove("is-dragging");
  };
  asa.addEventListener("pointerdown", enPuntero);
  window.addEventListener("pointermove", enMove);
  window.addEventListener("pointerup", enUp);
  shell.__chatDragCleanup = () => {
    window.removeEventListener("pointermove", enMove);
    window.removeEventListener("pointerup", enUp);
  };
}

function armarBurbuja(msg) {
  const burbuja = elChat("div");
  burbuja.className = "chat-burbuja" + (msg.propia ? " es-propia" : "");
  const quien = elChat("span", burbuja);
  quien.className = "chat-burbuja-autor";
  const yo = identidadRemitenteChat();
  quien.textContent = msg.propia
    ? String(msg.autor || yo.nombre || "Tú").trim()
    : String(msg.autor || "").trim() || "Contacto";
  burbuja.appendChild(quien);
  const medio = nodoMedio(msg.medio);
  if (medio) burbuja.appendChild(medio);
  if (msg.texto) {
    const p = elChat("p", burbuja);
    p.textContent = msg.texto;
    burbuja.appendChild(p);
  }
  const hora = elChat("time", burbuja);
  hora.textContent = horaChat(msg.en);
  burbuja.appendChild(hora);
  return burbuja;
}

function guardarMensajeEnCacheLocal(clave, nombre, item, rutas = []) {
  if (!clave) return;
  const cache = leerCacheChat();
  const prev = cache.grupos[clave] || { clave, nombre, mensajes: [], rutas: [], actualizadoEn: Date.now() };
  const mensajes = fusionarMensajesCache(prev.mensajes, [item]);
  guardarCacheChat({
    abiertoId: clave,
    grupos: {
      [clave]: {
        clave,
        nombre: nombre || prev.nombre || "Chat",
        actualizadoEn: Date.now(),
        rutas: [...new Set([...(prev.rutas || []), ...rutas])],
        mensajes,
      },
    },
  });
}

async function marcarConversacionLeidaParaMi(correoId) {
  const id = String(correoId || "").trim();
  if (!id) return;
  await marcarDocumentoLeidoParaMi(COLECCION_CHAT, id);
  leidosLocalSesion.add(id);
  actualizarBadgeAlertas();
  pintarVentanaPrincipalChats();
  pintarVentanaListaChats();
}

async function enviarMensajeChat(snap, data, texto, archivo, est, meta = {}) {
  let medio = null;
  const correoId =
    meta.correoDocId ||
    idCorreoPadre(data) ||
    (!esRespuestaChat(data) ? snap?.id : "") ||
    String(meta.clave || chatAbiertoId || "").replace(/^correo:/i, "");
  if (!correoId) throw new Error("No hay correoId para guardar la respuesta.");
  if (archivo) {
    let url = "";
    try {
      url = (await subirArchivoCloudinaryChat(archivo, correoId)) || "";
    } catch (e) {
      console.warn("cloudinary chat:", e?.message || e);
    }
    if (!url) {
      try {
        const nombre = archivo.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "archivo";
        const ref = storageRef(storage, `${COLECCION_CHAT}/${correoId}/${Date.now()}-${nombre}`);
        await uploadBytes(ref, archivo, { contentType: archivo.type || "application/octet-stream" });
        url = await getDownloadURL(ref);
      } catch (e) {
        console.warn("storage chat:", e?.message || e);
      }
    }
    if (!url) {
      // Último recurso: embebe temporalmente el archivo como data URL para no bloquear el envío.
      url = await archivoADataUrlChat(archivo);
    }
    medio = { url, tipo: claseArchivo(archivo), nombre: archivo.name.slice(0, 120), mime: archivo.type || "" };
  }
  const yo = identidadRemitenteChat();
  const paraNombre = String(meta.nombre || meta.paraNombre || data.paraNombre || data.deNombre || "").trim();
  const paraId = String(meta.contactoId || meta.paraId || data.paraId || data.deId || "").trim();
  const paraDocumento = String(meta.paraDocumento || paraId || "").trim();
  const deDocumento = String(yo.documento || yo.id || "").trim();
  const ahora = Timestamp.now();
  const leidaPor = idsMarcadoresSesion();
  const item = {
    texto,
    mensaje: texto,
    autor: yo.nombre,
    de: yo.de,
    deNombre: yo.nombre,
    deId: yo.id || auth.currentUser?.uid || "",
    deDocumento,
    deEmail: yo.email || "",
    paraNombre,
    paraId,
    paraDocumento,
    rol: yo.rol,
    correoId,
    sede: data.sede || data.sedeNombre || "",
    en: Date.now(),
    creadoEn: ahora,
    actualizadoEn: ahora,
    tipo: "mensaje",
    clase: "mensaje",
  };
  if (medio) item.medio = medio;
  guardarMensajeEnCacheLocal(
    meta.clave || `correo:${String(correoId).toLowerCase()}`,
    paraNombre || tituloChat(data),
    serializarMensajeCache({ texto, autor: yo.nombre, en: item.en, propia: true, medio }),
    [`${COLECCION_CHAT}/${correoId}`]
  );
  const creado = await addDoc(collection(db, COLECCION_CHAT), item);
  try {
    // Protocolo Repdiapp / responder():
    // leidaPor = solo quien respondió → el otro ve el chat como nuevo (campana + push).
    await updateDoc(doc(db, COLECCION_CHAT, correoId), {
      actualizadoEn: ahora,
      ultimoMensaje: texto || (medio ? medio.nombre || "Archivo" : ""),
      ultimoDeId: yo.id || "",
      ultimoDeDocumento: deDocumento,
      ultimoDeNombre: yo.nombre,
      leidaPor,
      leida: false,
      estado: String(data.estado || "nuevo"),
    });
  } catch (e) {
    console.warn("actualizar conversacion padre:", e);
  }
  setTexto(est, `Mensaje enviado (${creado.id}).`);
}

function horaEstadoTelefono() {
  return new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function armarVentanaChat(grupo, est) {
  const snap = grupo.snaps[grupo.snaps.length - 1] || null;
  const data = snap?.data?.() || {};
  const rutaFallback = grupo.rutas?.[grupo.rutas.length - 1] || "";
  const contacto = contactoDelChat(grupo);
  const sede = contacto.nombre;
  grupo.nombre = sede;

  const shell = elChat("div");
  shell.id = "repdimar-chat-phone";
  shell.className = "chat-phone-flotante";
  shell.setAttribute("role", "dialog");
  shell.setAttribute("aria-label", `Chat con ${sede}`);
  const enApp = chatAppActiva();
  if (chatAppModoPanel && chatPhonePos.left != null && chatPhonePos.top != null) {
    shell.style.left = `${chatPhonePos.left}px`;
    shell.style.top = `${chatPhonePos.top}px`;
    shell.style.right = "auto";
    shell.style.bottom = "auto";
    if (Number.isFinite(chatPhoneSize.width) && Number.isFinite(chatPhoneSize.height)) {
      shell.style.width = `${chatPhoneSize.width}px`;
      shell.style.height = `${chatPhoneSize.height}px`;
    }
  } else if (!enApp && chatPhonePos.left != null && chatPhonePos.top != null) {
    shell.style.left = `${chatPhonePos.left}px`;
    shell.style.top = `${chatPhonePos.top}px`;
    shell.style.right = "auto";
    shell.style.bottom = "auto";
  }
  if (enApp) shell.classList.add("is-pip");
  if (chatPhoneMin) shell.classList.add("is-min");

  const phone = elChat("div");
  phone.className = "chat-phone";

  const bezel = elChat("div");
  bezel.className = "chat-phone-bezel";

  const notch = elChat("div");
  notch.className = "chat-phone-notch";
  notch.setAttribute("aria-hidden", "true");

  const screen = elChat("section");
  screen.className = "chat-ventana";

  const status = elChat("div");
  status.className = "chat-phone-status";
  status.innerHTML = `<span>${horaEstadoTelefono()}</span><span class="chat-phone-status-actions"></span>`;

  const head = elChat("header");
  head.className = "chat-ventana-head";
  const volver = elChat("button");
  volver.type = "button";
  volver.className = "chat-volver";
  volver.setAttribute("aria-label", "Volver a chats");
  volver.textContent = "‹";
  const cerrarChat = () => {
    chatEmojiAbierto = false;
    limpiarArchivoChat();
    guardarCacheChat({
      abiertoId: "",
      pos: chatPhonePos,
      borrador: chatAbiertoId ? { [chatAbiertoId]: chatBorrador } : {},
    });
    cerrarTelefonoChat(true);
  };
  volver.addEventListener("click", cerrarChat);
  const avatar = elChat("span");
  avatar.className = "chat-phone-avatar";
  pintarAvatarContacto(avatar, contacto);
  const titulos = elChat("div");
  titulos.className = "chat-ventana-titulos";
  const nombre = elChat("strong");
  nombre.textContent = sede;
  const sub = elChat("small");
  const estadoContacto = presenciaDeContactoChat(contacto);
  if (grupo.desdeCache && !grupo.snaps.length) sub.textContent = "desde cache local";
  else sub.textContent = etiquetaPresenciaChat(estadoContacto);
  sub.classList.toggle("is-online", estadoContacto === "online");
  sub.classList.toggle("is-offline", estadoContacto === "offline");
  sub.classList.toggle("is-ocupado", estadoContacto === "ocupado");
  titulos.append(nombre, sub);
  const menuChat = armarBotonEliminarChat(grupo, est);
  const acciones = elChat("div");
  acciones.className = "chat-ventana-acciones";
  acciones.style.cssText =
    "display:flex;flex-direction:row;align-items:center;gap:4px;margin-left:auto;flex:0 0 auto;";
  const btnMin = elChat("button");
  btnMin.type = "button";
  btnMin.className = "chat-phone-min";
  btnMin.textContent = chatPhoneMin ? "□" : "─";
  btnMin.title = chatPhoneMin ? "Restaurar" : "Minimizar";
  btnMin.setAttribute("aria-label", chatPhoneMin ? "Restaurar chat" : "Minimizar chat");
  btnMin.style.cssText =
    "display:grid;place-items:center;width:24px;height:24px;min-width:24px;border:0;border-radius:50%;background:rgba(0,0,0,.35);color:#fff;font-size:0.95rem;font-weight:800;line-height:1;cursor:pointer;flex:0 0 24px;";
  btnMin.addEventListener("click", (ev) => {
    ev.stopPropagation();
    chatPhoneMin = !chatPhoneMin;
    aplicarMinimizadoTelefonoChat();
  });
  const btnX = elChat("button");
  btnX.type = "button";
  btnX.className = "chat-phone-cerrar";
  btnX.setAttribute("aria-label", "Cerrar ventana de chat");
  btnX.textContent = "×";
  btnX.style.cssText =
    "display:grid;place-items:center;width:24px;height:24px;min-width:24px;border:0;border-radius:50%;background:rgba(0,0,0,.35);color:#fff;font-size:1rem;font-weight:800;line-height:1;cursor:pointer;flex:0 0 24px;";
  btnX.addEventListener("click", cerrarChat);
  const statusAcciones = status.querySelector(".chat-phone-status-actions");
  if (statusAcciones) {
    statusAcciones.append(btnMin, btnX);
  }
  acciones.append(menuChat);
  head.append(volver, avatar, titulos, acciones);
  head.addEventListener("click", (ev) => {
    if (!chatPhoneMin) return;
    if (ev.target.closest("button, a, input")) return;
    chatPhoneMin = false;
    aplicarMinimizadoTelefonoChat();
  });
  if (!enApp) habilitarArrastreTelefono(shell, head);

  for (const item of grupo.snaps) pedirSubhilo(item);
  const cinta = elChat("div");
  cinta.className = "chat-mensajes";
  for (const msg of grupo.mensajes) cinta.appendChild(armarBurbuja(msg));
  if (!cinta.childElementCount) {
    const vacio = elChat("p");
    vacio.className = "chat-vacio";
    vacio.textContent = "Aún no hay mensajes. Escribe el primero.";
    cinta.appendChild(vacio);
  }

  const emojis = elChat("div");
  emojis.className = "chat-emojis";
  emojis.hidden = !chatEmojiAbierto;
  for (const emoji of EMOJIS_CHAT) {
    const op = elChat("button");
    op.type = "button";
    op.className = "chat-emoji";
    op.textContent = emoji;
    op.addEventListener("click", () => {
      chatBorrador += emoji;
      const campo = screen.querySelector(".chat-campo");
      if (campo instanceof HTMLInputElement) {
        campo.value = chatBorrador;
        campo.focus();
      }
    });
    emojis.appendChild(op);
  }

  const previo = elChat("div");
  previo.className = "chat-previo";
  previo.hidden = !chatArchivo;
  if (chatArchivo) {
    const etiqueta = elChat("span");
    etiqueta.textContent = chatArchivo.name;
    const quitar = elChat("button");
    quitar.type = "button";
    quitar.setAttribute("aria-label", "Quitar archivo");
    quitar.textContent = "×";
    quitar.addEventListener("click", () => {
      limpiarArchivoChat();
      firmaChatPintada = "";
      pintarPanelAlertas(docsAlertas);
    });
    previo.append(etiqueta, quitar);
  }

  const form = elChat("form");
  form.className = "chat-composer";
  const btnEmoji = elChat("button");
  btnEmoji.type = "button";
  btnEmoji.className = "chat-icono";
  btnEmoji.setAttribute("aria-label", "Emojis");
  btnEmoji.textContent = "😊";
  btnEmoji.addEventListener("click", () => {
    chatEmojiAbierto = !chatEmojiAbierto;
    emojis.hidden = !chatEmojiAbierto;
  });
  const btnClip = elChat("button");
  btnClip.type = "button";
  btnClip.className = "chat-icono";
  btnClip.setAttribute("aria-label", "Adjuntar multimedia");
  btnClip.textContent = "📎";
  const file = elChat("input");
  file.type = "file";
  file.hidden = true;
  file.accept = "image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx";
  btnClip.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const elegido = file.files && file.files[0];
    file.value = "";
    if (!elegido) return;
    if (elegido.size > CHAT_ARCHIVO_MAX) {
      setTexto(est, "El archivo supera 8 MB.");
      return;
    }
    limpiarArchivoChat();
    chatArchivo = elegido;
    chatArchivoUrl = URL.createObjectURL(elegido);
    firmaChatPintada = "";
    pintarPanelAlertas(docsAlertas);
  });
  const campo = elChat("input");
  campo.type = "text";
  campo.className = "chat-campo";
  campo.placeholder = "Mensaje";
  campo.value = chatBorrador;
  campo.autocomplete = "off";
  campo.addEventListener("input", () => {
    chatBorrador = campo.value;
    if (chatAbiertoId) guardarCacheChat({ borrador: { [chatAbiertoId]: chatBorrador } });
  });
  const enviar = elChat("button");
  enviar.type = "submit";
  enviar.className = "chat-enviar";
  enviar.setAttribute("aria-label", "Enviar");
  enviar.textContent = "➤";
  enviar.disabled = chatEnviando;
  form.append(btnEmoji, btnClip, file, campo, enviar);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const texto = chatBorrador.trim();
    if ((!texto && !chatArchivo) || chatEnviando) return;
    chatEnviando = true;
    enviar.disabled = true;
    const archivo = chatArchivo;
    void enviarMensajeChat(snap, data, texto, archivo, est, {
      clave: grupo.clave,
      nombre: sede,
      paraNombre: sede,
      contactoId: contacto.id || "",
      paraId: contacto.id || "",
      ruta: rutaFallback,
      correoDocId: grupo.correoDocId || String(grupo.clave || "").replace(/^correo:/i, ""),
    })
      .then(() => {
        chatBorrador = "";
        chatEmojiAbierto = false;
        limpiarArchivoChat();
        firmaChatPintada = "";
        if (grupo.clave) guardarCacheChat({ borrador: { [grupo.clave]: "" } });
      })
      .catch((e) => setTexto(est, e?.message || "No se pudo enviar."))
      .finally(() => {
        chatEnviando = false;
        pintarTelefonoChat();
      });
  });

  const home = elChat("div");
  home.className = "chat-phone-home";
  home.setAttribute("aria-hidden", "true");

  screen.append(status, head, cinta, emojis, previo, form, home);
  bezel.append(notch, screen);
  phone.appendChild(bezel);
  shell.appendChild(phone);

  requestAnimationFrame(() => {
    cinta.scrollTop = cinta.scrollHeight;
    if (chatBorrador) campo.focus();
  });
  return shell;
}

function pintarTelefonoChat() {
  const est = $("usuarios-alertas-estado");
  const grupos = gruposChat(docsCorreoActuales());
  const abierto = chatAbiertoId ? grupos.find((g) => g.clave === chatAbiertoId) : null;
  if (!abierto) {
    if ($("repdimar-chat-phone")) cerrarTelefonoChat(true);
    return;
  }
  // La conversación solo vive en la app aparte, no en la web.
  if (!chatAppActiva()) {
    document.getElementById("repdimar-chat-phone")?.remove();
    return;
  }
  // Con la lista visible no montar el teléfono (evita que un refresco lo ponga encima).
  // Excepción: si la lista está oculta a propósito → modo conversación (estilo teléfono).
  const principal = $("repdimar-chats-principal");
  if (principal && !principal.hidden) {
    const phone = $("repdimar-chat-phone");
    if (phone) {
      if (typeof phone.__chatDragCleanup === "function") phone.__chatDragCleanup();
      phone.remove();
    }
    document.getElementById("repdimar-chat-phone")?.remove();
    firmaChatPintada = "";
    return;
  }
  const firma = firmaConversacion(abierto);
  const actual = $("repdimar-chat-phone");
  if (firma === firmaChatPintada && actual?.querySelector(".chat-ventana")) return;
  firmaChatPintada = firma;
  if (actual && typeof actual.__chatDragCleanup === "function") actual.__chatDragCleanup();
  actual?.remove();
  document.getElementById("repdimar-chat-phone")?.remove();
  chatAppWin.document.body.appendChild(armarVentanaChat(abierto, est));
  aplicarMinimizadoTelefonoChat();
  if (!chatPhoneMin) {
    try {
      chatAppWin.document.title = `Chat · ${abierto.nombre}`;
      chatAppWin.focus();
    } catch {
      /* ignore */
    }
  }
}

/** @param {import("firebase/firestore").QueryDocumentSnapshot[]} docs */
export function pintarPanelAlertas(docs) {
  docsAlertas = docs || [];
  restaurarEstadoChatDesdeCache();
  asegurarTiposAlertas();
  const cont = $("usuarios-alertas-lista");
  const est = $("usuarios-alertas-estado");
  actualizarBadgeAlertas();
  const avisos = solicitudesVisibles(docsAlertas).filter((d) => !esCorreo(d.data() || {}, d.ref?.path || ""));
  marcarTiposAlertas(contarAvisosSinLeer(), contarChatsSinLeer());
  const pop = $("usuarios-alertas-popover");
  pop?.classList.remove("is-chat");
  vistaAlertas = "notificacion";

  if (cont) {
    const visibles = avisos.slice().sort((a, b) => fechaAlertaMs(b.data()) - fechaAlertaMs(a.data()));
    cont.replaceChildren();
    if (!visibles.length) setTexto(est, "Sin notificaciones.");
    else {
      setTexto(est, visibles.length === 1 ? "1 notificación" : `${visibles.length} notificaciones`);
      for (const snap of visibles) cont.appendChild(armarNotificacion(snap, est));
    }
  }
  pintarVentanaListaChats();
  pintarVentanaPrincipalChats();
  pintarTelefonoChat();
  evaluarNotificacionesEscritorio();
}

/** @param {import("firebase/firestore").QueryDocumentSnapshot[]} docs */
function renderListaAlertas(docs) {
  pintarPanelAlertas(docs);
}

function refrescarPanelDesdeFuentes() {
  renderListaAlertas(docsAlertas);
}

function soporteNotificacionEscritorio() {
  return typeof window !== "undefined" && "Notification" in window;
}

export function estadoPermisoNotificacionEscritorio() {
  if (!soporteNotificacionEscritorio()) return "unsupported";
  return Notification.permission;
}

/** Pedir permiso (llamar desde un clic/gesto del usuario). */
export async function solicitarPermisoNotificacionEscritorio() {
  if (!soporteNotificacionEscritorio()) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  try {
    const perm = await Notification.requestPermission();
    return perm;
  } catch {
    return Notification.permission;
  }
}

function iconoNotificacionEscritorio() {
  try {
    return new URL("logorep.png", document.baseURI).href;
  } catch {
    return "logorep.png";
  }
}

function puedeMostrarNotificacionEscritorio() {
  return (
    soporteNotificacionEscritorio() &&
    Notification.permission === "granted" &&
    leerPreferenciaNotifEscritorio()
  );
}

function enCooldownNotifEscritorio(tag) {
  const ahora = Date.now();
  const prev = escritorioNotifCooldown.get(tag) || 0;
  if (ahora - prev < ESCRITORIO_NOTIF_COOLDOWN_MS) return true;
  escritorioNotifCooldown.set(tag, ahora);
  return false;
}

/**
 * @param {{ titulo: string, cuerpo?: string, tag: string, onClick?: () => void }} opts
 */
function mostrarNotificacionEscritorio(opts) {
  if (!puedeMostrarNotificacionEscritorio()) return null;
  const tag = String(opts.tag || "repdimar");
  if (enCooldownNotifEscritorio(tag)) return null;
  try {
    const n = new Notification(opts.titulo || "REPDIMAR", {
      body: String(opts.cuerpo || "").slice(0, 180),
      tag,
      renotify: true,
      silent: false,
      icon: iconoNotificacionEscritorio(),
      badge: iconoNotificacionEscritorio(),
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        /* ignore */
      }
      try {
        opts.onClick?.();
      } catch (e) {
        console.warn("click notif escritorio:", e);
      }
      try {
        n.close();
      } catch {
        /* ignore */
      }
    };
    return n;
  } catch (e) {
    console.warn("notif escritorio:", e);
    return null;
  }
}

function firmaMsgEscritorio(grupo, msg) {
  return `chat:${grupo?.clave || ""}:${msg?.en || 0}:${String(msg?.texto || "").slice(0, 40)}:${msg?.medio?.url || ""}`;
}

function firmaAlertaEscritorio(snap) {
  const data = snap?.data?.() || {};
  return `alerta:${snap.id}:${fechaAlertaMs(data)}:${String(data.estado || "")}`;
}

function abrirDesdeNotificacionChat(grupo) {
  void solicitarPermisoNotificacionEscritorio();
  void abrirListaChatsComoApp()
    .then(() => {
      if (grupo) abrirGrupoChat(grupo);
    })
    .catch(() => {
      if (grupo) abrirGrupoChat(grupo);
    });
}

function abrirDesdeNotificacionAlerta(snap) {
  void solicitarPermisoNotificacionEscritorio();
  setVentanaListaChatsAbierta(true);
  if (snap) {
    const est = $("usuarios-alertas-estado") || $("repdimar-chats-foot");
    abrirDialogoDetalleAlerta(snap, est, document.body);
  }
}

function sembrarNotificacionesEscritorioVistas() {
  escritorioNotifVistos.clear();
  for (const grupo of gruposChat(docsCorreoActuales())) {
    for (const msg of grupo.mensajes || []) {
      escritorioNotifVistos.add(firmaMsgEscritorio(grupo, msg));
    }
  }
  for (const snap of avisosActuales()) {
    escritorioNotifVistos.add(firmaAlertaEscritorio(snap));
  }
  escritorioNotifListo = true;
}

function evaluarNotificacionesEscritorio() {
  if (!escritorioNotifListo) {
    // Esperar a tener al menos una fuente cargada para no notificar el histórico.
    if (!docsChat.length && !docsAlertas.length) return;
    sembrarNotificacionesEscritorioVistas();
    return;
  }
  if (!puedeMostrarNotificacionEscritorio()) return;

  const tabOculta = typeof document !== "undefined" && document.hidden;

  for (const grupo of gruposChat(docsCorreoActuales())) {
    const msgs = grupo.mensajes || [];
    if (!msgs.length) continue;
    const ult = msgs[msgs.length - 1];
    const firma = firmaMsgEscritorio(grupo, ult);
    if (escritorioNotifVistos.has(firma)) continue;
    escritorioNotifVistos.add(firma);
    // Solo mensajes ajenos y chats no leídos para mí.
    if (ult?.propia) continue;
    if (!grupoChatSinLeer(grupo)) continue;
    // Si ya estoy viendo esa conversación en primer plano, no molestar.
    if (!tabOculta && chatAppActiva() && chatAbiertoId === grupo.clave && !chatPhoneMin) continue;

    const contacto = enriquecerContactoChat(contactoDelChat(grupo));
    const nombre = contacto.nombre || grupo.nombre || "Chat";
    const cuerpo = truncarTextoUi(resumenMensaje(ult) || "Nuevo mensaje", 120);
    mostrarNotificacionEscritorio({
      titulo: `Chat · ${nombre}`,
      cuerpo,
      tag: `repdimar-chat-${grupo.clave}`,
      onClick: () => abrirDesdeNotificacionChat(grupo),
    });
  }

  for (const snap of avisosActuales()) {
    const data = snap.data() || {};
    // Los chats ya se avisaron arriba.
    if (esConversacionRaiz(data)) continue;
    const firma = firmaAlertaEscritorio(snap);
    if (escritorioNotifVistos.has(firma)) continue;
    escritorioNotifVistos.add(firma);
    if (esAlertaLeida(data, snap.id)) continue;

    const titulo = truncarTextoUi(tituloAlerta(data), 60);
    const cuerpo = truncarTextoUi(textoAlerta(data), 120);
    mostrarNotificacionEscritorio({
      titulo: `Alerta · ${titulo}`,
      cuerpo,
      tag: `repdimar-alerta-${snap.id}`,
      onClick: () => abrirDesdeNotificacionAlerta(snap),
    });
  }
}

async function hidratarOperadoresDocsChat(docs) {
  const resultados = await Promise.allSettled(
    docs.map((d) => hidratarOperadorChat(d.id, d.data() || {}))
  );
  const filas = [];
  for (const r of resultados) {
    if (r.status === "fulfilled" && r.value) filas.push(r.value);
    else if (r.status === "rejected") console.warn("hidratar operador chat:", r.reason);
  }
  return filas;
}

function suscribirOperatorsChat() {
  if (operatorsChatIniciado) return;
  operatorsChatIniciado = true;
  try {
    onSnapshot(
      collection(db, COLECCION_OPERATORS),
      (snap) => {
        void hidratarOperadoresDocsChat(snap.docs)
          .then((filas) => {
            aplicarListaOperadoresChat(filas);
            firmaChatPintada = "";
            if (vistaContactosNuevoChat) pintarVentanaPrincipalChats();
            else refrescarPanelDesdeFuentes();
          })
          .catch((e) => console.warn("hidratar operators chat:", e));
      },
      (err) => console.warn("operators chat:", err?.message || err)
    );
  } catch (e) {
    console.warn("operators chat:", e);
    operatorsChatIniciado = false;
  }
}

async function asegurarOperadoresChatListos() {
  suscribirOperatorsChat();
  if (listaOperadoresChat.length) return listaOperadoresChat;
  if (operatorsChatCarga) {
    await operatorsChatCarga;
    return listaOperadoresChat;
  }
  operatorsChatCarga = (async () => {
    const snap = await getDocs(collection(db, COLECCION_OPERATORS));
    const filas = await hidratarOperadoresDocsChat(snap.docs);
    aplicarListaOperadoresChat(filas);
  })();
  try {
    await operatorsChatCarga;
  } finally {
    operatorsChatCarga = null;
  }
  return listaOperadoresChat;
}

function suscribirAlertas() {
  try {
    onSnapshot(
      collection(db, COLECCION_ALERTAS),
      (snap) => {
        docsAlertas = snap.docs;
        refrescarPanelDesdeFuentes();
        void ignorarSolicitudesRepetidas(snap.docs);
        void depurarAlertasRevisadas(snap.docs);
      },
      (err) => {
        console.error("alertas:", err);
        actualizarBadgeAlertas([]);
        const el = $("usuarios-alertas-estado");
        if (el) {
          el.textContent = `No se pudo leer "${COLECCION_ALERTAS}": ${err?.message || err}. Revisa reglas de Firestore.`;
        }
      }
    );

    onSnapshot(
      collection(db, COLECCION_CHAT),
      (snap) => {
        docsChat = snap.docs;
        firmaChatPintada = "";
        refrescarPanelDesdeFuentes();
      },
      (err) => {
        console.error("alertas y mensajes:", err);
        const el = $("usuarios-alertas-estado");
        if (el) {
          el.textContent = `No se pudo leer "${COLECCION_CHAT}": ${err?.message || err}.`;
        }
      }
    );

    suscribirOperatorsChat();
  } catch (e) {
    console.error(e);
    actualizarBadgeAlertas([]);
    const el = $("usuarios-alertas-estado");
    if (el) el.textContent = e?.message || String(e);
  }
}

function inyectarMarkupPanel() {
  if ($("usuarios-alertas-popover")) return;
  const dock = document.createElement("div");
  dock.id = "usuarios-alertas-dock";
  dock.className = "alertas-dock-solo-popup";
  dock.setAttribute("aria-hidden", "true");
  dock.innerHTML = `
    <div id="usuarios-alertas-popover" class="alertas-popover" role="dialog" aria-label="Alertas en tiempo real" aria-hidden="true">
      <div class="alertas-popover-head">
        <span>Alertas</span>
        <button type="button" id="usuarios-alertas-cerrar" class="alertas-cerrar" aria-label="Cerrar panel de alertas">&times;</button>
      </div>
      <div id="usuarios-alertas-lista" class="alertas-lista"></div>
      <div class="estado-msg" id="usuarios-alertas-estado"></div>
    </div>
  `;
  document.body.appendChild(dock);
}

function cablearEventosGlobales() {
  const btnCerrar = $("usuarios-alertas-cerrar");

  window.repdimarToggleAlertasPanel = () => {
    cerrarUiAlertasAbiertas();
    toggleVentanaListaChats();
  };

  btnCerrar?.addEventListener("click", () => setAlertasPanelAbierto(false));

  window.addEventListener("resize", () => {
    if ($("usuarios-alertas-popover")?.classList.contains("is-open")) {
      posicionarAlertasPopoverJuntoNavbar();
    }
  });

  document.addEventListener("click", (e) => {
    const pop = $("usuarios-alertas-popover");
    const navBtn = document.getElementById("repdimar-nav-alertas-btn");
    const phone = $("repdimar-chat-phone");
    if (!pop?.classList.contains("is-open")) return;
    const target = /** @type {Node | null} */ (e.target);
    if (target && pop.contains(target)) return;
    if (target && navBtn?.contains(target)) return;
    if (target && phone?.contains(target)) return;
    setAlertasPanelAbierto(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("repdimar-chat-phone")) {
      cerrarTelefonoChat(true);
      return;
    }
    if ($("repdimar-chats-ventana") && !$("repdimar-chats-ventana").hidden) {
      setVentanaListaChatsAbierta(false);
      return;
    }
    setAlertasPanelAbierto(false);
  });
}

window.repdimarToggleAlertasPanel = () => {
  cerrarUiAlertasAbiertas();
  toggleVentanaListaChats();
};

/**
 * Inicializa el popover de alertas solo en páginas que no cargan `usuarios.js`.
 */
function cablearMenusChatGlobales() {
  if (document.documentElement.dataset.chatMenusOn) return;
  document.documentElement.dataset.chatMenusOn = "1";
  document.addEventListener("click", (e) => {
    if (e.target.closest(".chat-menu-wrap")) return;
    cerrarMenusChatAbiertos();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cerrarMenusChatAbiertos();
  });
}

async function publicarPresenciaChat(online) {
  const yo = identidadRemitenteChat();
  const id = String(yo.id || "").trim();
  if (!id) return;
  try {
    await updateDoc(doc(db, COLECCION_OPERATORS, id), {
      enLinea: Boolean(online),
      online: Boolean(online),
      ultimaPresencia: serverTimestamp(),
      fechaUltimaActividad: serverTimestamp(),
    });
  } catch (e) {
    console.warn("presencia chat:", e?.message || e);
  }
}

function detenerHeartbeatPresenciaChat() {
  if (presenciaChatTimer) {
    clearInterval(presenciaChatTimer);
    presenciaChatTimer = null;
  }
}

function iniciarHeartbeatPresenciaChat() {
  detenerHeartbeatPresenciaChat();
  if (!estaRepdimarOnline()) return;
  presenciaChatTimer = setInterval(() => {
    if (!estaRepdimarOnline()) {
      detenerHeartbeatPresenciaChat();
      return;
    }
    void publicarPresenciaChat(true);
  }, PRESENCIA_HEARTBEAT_MS);
}

function sincronizarPresenciaChatDesdeOnline() {
  const online = estaRepdimarOnline();
  void publicarPresenciaChat(online);
  if (online) iniciarHeartbeatPresenciaChat();
  else detenerHeartbeatPresenciaChat();
  for (const op of listaOperadoresChat) {
    op.presencia = estadoPresenciaOperadorChat(op.data, op.id);
    op.online = op.presencia === "online";
  }
  if (chatAppActiva()) {
    pintarVentanaPrincipalChats();
    if (chatAbiertoId) pintarTelefonoChat();
  }
}

function cablearPresenciaChat() {
  sincronizarPresenciaChatDesdeOnline();
  window.addEventListener("repdimar-online-change", () => {
    sincronizarPresenciaChatDesdeOnline();
  });
}

export function initRepdimarAlertasGlobales() {
  window.repdimarToggleAlertasPanel = () => {
    cerrarUiAlertasAbiertas();
    toggleVentanaListaChats();
  };
  window.repdimarSolicitarNotificacionesEscritorio = () => solicitarPermisoNotificacionEscritorio();
  if (inicializado) return;
  inicializado = true;
  cablearMenusChatGlobales();
  cablearPresenciaChat();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) evaluarNotificacionesEscritorio();
  });
  if ($("usuarios-alertas-popover")) {
    // En usuarios.js ya hay suscripción a `alertas`; aquí solo chat + operadores.
    onSnapshot(
      collection(db, COLECCION_CHAT),
      (snap) => {
        docsChat = snap.docs;
        firmaChatPintada = "";
        refrescarPanelDesdeFuentes();
      },
      (err) => console.error("alertas y mensajes:", err)
    );
    suscribirOperatorsChat();
    if (getChatsPrincipalOpen()) {
      chatAppModoPanel = true;
      chatAppWin = window;
      setVentanaPrincipalChatsAbierta(true);
    }
    return;
  }
  inyectarMarkupPanel();
  cablearEventosGlobales();
  suscribirAlertas();
  if (getChatsPrincipalOpen()) {
    chatAppModoPanel = true;
    chatAppWin = window;
    setVentanaPrincipalChatsAbierta(true);
  }
}

window.addEventListener("repdimar-auth-changed", (e) => {
  const evt = /** @type {CustomEvent<{ user?: unknown }>} */ (e);
  if (evt.detail?.user) return;
  const pop = $("usuarios-alertas-popover");
  if (pop?.classList.contains("is-open")) setAlertasPanelAbierto(false);
  setVentanaListaChatsAbierta(false);
  cerrarTelefonoChat(true);
});
