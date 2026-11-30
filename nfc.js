// nfc.js — UID con ACS ACR122U: WebUSB+CCID y/o Web Serial API
import {
  auth,
  collection,
  db,
  doc,
  getDoc,
  getDocs,
  deleteField,
  deleteObject,
  getDocFromServer,
  getDownloadURL,
  listAll,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  storage,
  storageRef,
  uploadBytes,
} from "./firebase-init.js?v=actualiza2";
import { anunciarRolOperador, leerRolDocumento, parcheRolDocumento } from "./auth-shared.js?v=acceso12";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";
import { abrirCampos } from "./repdimar-cifrado.js?v=cifrado1";

/** Advanced Card Systems — fabricante del ACR122U (filtro USB opcional). */
const ACS_USB_VENDOR_ID = 0x072f;

/**
 * GET DATA (UID) estilo ACS — varios Le para cubrir UID 4/7/10 bytes y firmware distinto.
 * Misma secuencia en COM y WebUSB.
 */
const ORDENES_GET_UID_ACS = [
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x00]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x01]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x02]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x04]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x05]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x07]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x08]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x0a]),
  new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x0b]),
];

function $(id) {
  return document.getElementById(id);
}

function hayWebSerial() {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

/** Web NFC (NDEFReader): solo Chrome/Android con hardware NFC — no existe en Windows ni en Safari iOS. */
function hayWebNfc() {
  return typeof window !== "undefined" && "NDEFReader" in window;
}

function contextoSeguroParaSerial() {
  return typeof window !== "undefined" && window.isSecureContext === true;
}

/** Texto para errores SecurityError / WebUSB / Web Serial cuando no hay contexto seguro. */
function textoAyudaContextoSeguro() {
  const protocol = typeof location !== "undefined" ? location.protocol : "";
  const host = typeof location !== "undefined" ? location.hostname : "";
  const parts = [];
  if (protocol === "file:") {
    parts.push("No abras el HTML con doble clic (file://).");
  }
  if (
    protocol === "http:" &&
    host &&
    !/^127\.0\.0\.1$/i.test(host) &&
    !/^localhost$/i.test(host)
  ) {
    parts.push(
      `Las páginas abiertas por IP (http://${host}) no son contexto seguro en Chrome/Edge. Usa http://127.0.0.1:PUERTO o http://localhost:PUERTO.`
    );
  }
  parts.push(
    "En la carpeta del proyecto ejecuta en una terminal: npx --yes serve .  y abre la URL que indique (por ejemplo http://localhost:3000/NFC.html)."
  );
  return parts.join(" ");
}

/** Fallos típicos de `SerialPort.open()` (COM ocupado, driver inestable, etc.). */
function esFalloOpenSerialTipico(e) {
  const name = String(e?.name ?? "");
  const lower = String(e?.message ?? "").toLowerCase();
  return (
    name === "NetworkError" ||
    name === "InvalidStateError" ||
    /failed to open serial port/.test(lower) ||
    /could not open/.test(lower) ||
    /failed to execute 'open'/.test(lower)
  );
}

/**
 * Fallos típicos de `SerialPort.open()` en Chrome/Edge (mensaje en inglés: «Failed to open serial port»).
 * Suele ser COM ocupado, driver Virtual COM distinto en otro PC, o baud incorrecto.
 * @returns {{ corto: string; detalle: string }}
 */
function resaltarAyudaPuenteLector() {
  const detalles = $("nfc-opciones-adicionales");
  if (detalles instanceof HTMLDetailsElement) {
    detalles.open = true;
  }
  const caja = $("nfc-puente-caja");
  if (caja) {
    caja.classList.add("nfc-puente-alerta");
    try {
      caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (_) {
      /* noop */
    }
  }
  iniciarPuenteLector();
}

function mensajeErrorAperturaPuertoSerie(e) {
  if (esFalloOpenSerialTipico(e)) {
    resaltarAyudaPuenteLector();
    return {
      corto:
        "Error de puerto COM en este PC. Use el puente local (no necesita COM).",
      detalle:
        "Con la página publicada, en CADA computador: 1) Instale Node.js LTS. " +
        "2) Ejecute iniciar-lector.bat (carpeta con lector-puente.js y lector-puente.ps1) y deje la ventana abierta. " +
        "3) Enchufe el ACR122U. 4) Abra NFC en Chrome/Edge y acerque la tarjeta. " +
        "«Conectar lector» por COM solo funciona si ese PC tiene driver Virtual COM; el puente Windows es la opción estable.",
    };
  }
  const msg = String(e?.message ?? "");
  if (msg.trim()) return { corto: msg, detalle: "" };
  return { corto: "Error al abrir el puerto serie.", detalle: "" };
}

/**
 * Abre el puerto: reintento corto y, si falla, prueba otras velocidades típicas ACS.
 * @param {SerialPort} port
 * @param {number} baudRate
 */
async function abrirPuertoSerialIntentar(port, baudRate) {
  const preferido = Number(baudRate) || 9600;
  const candidatos = [
    preferido,
    9600,
    115200,
    19200,
    38400,
    57600,
  ].filter((v, i, arr) => Number.isFinite(v) && arr.indexOf(v) === i);

  let ultimoError = null;
  for (let i = 0; i < candidatos.length; i++) {
    const baud = candidatos[i];
    try {
      await port.open({ baudRate: baud });
      const sel = $("nfc-serial-baud");
      if (sel && String(sel.value) !== String(baud)) {
        sel.value = String(baud);
      }
      if (i > 0) {
        mensajeEstado(
          `Puerto abierto a ${baud} baudios (autoajuste).`,
          "ok"
        );
      }
      return baud;
    } catch (e) {
      ultimoError = e;
      if (!esFalloOpenSerialTipico(e)) throw e;
      try {
        await port.close();
      } catch (_) {
        /* puede no estar abierto */
      }
      await new Promise((r) => setTimeout(r, i === 0 ? 450 : 250));
    }
  }
  throw ultimoError || new Error("Failed to open serial port");
}

/** Si ya hay contexto seguro, SecurityError suele ser bloqueo USB del navegador o el driver CCID de Windows. */
function mensajeSecurityErrorOperacionUsb() {
  if (contextoSeguroParaSerial()) {
    mensajeEstado(
      "WebUSB bloqueado (SecurityError). No sigas con «USB directo» en Windows: usa Virtual COM y «Seleccionar lector» arriba.",
      true,
      "El candado (permisos USB) casi nunca arregla esto: el PC suele tener el lector con driver CCID y Chrome no puede usar WebUSB. La salida estable es ACS Virtual COM + puerto COM."
    );
  } else {
    mensajeEstado(
      "Permiso denegado o página no segura. " + textoAyudaContextoSeguro(),
      true
    );
  }
}

function bytesAHexUpper(u8) {
  return [...u8].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * Interpreta buffers típicos del ACR122U / firmware ACS: datos + SW1 SW2 = 90 00, o bloque crudo 4–10 bytes (UID).
 * @param {Uint8Array} u8
 * @returns {string | null} hex UID sin espacios
 */
function intentarUidDesdeBufferAcr(u8) {
  const n = u8.length;
  if (n < 4) return null;

  if (n >= 6 && u8[n - 2] === 0x90 && u8[n - 1] === 0x00) {
    const body = u8.slice(0, n - 2);
    const pn = uidDesdePn532(body);
    if (pn) return pn;
    if (body.length >= 4 && body.length <= 10) return bytesAHexUpper(body);
    return null;
  }

  if (
    (n === 4 || n === 7 || n === 10) &&
    u8[0] !== 0x80 &&
    u8[0] !== 0x81 &&
    u8[0] !== 0x83 &&
    u8[0] !== 0x6f &&
    u8[0] !== 0x62
  ) {
    return bytesAHexUpper(u8);
  }

  return null;
}

/** Serial comparable (mayúsculas, sin espacios ni dos puntos). */
function normalizarSerialNfc(serial) {
  if (serial == null) return "";
  return String(serial).replace(/[\s:-]/g, "").toUpperCase();
}

function extraerHexUidRelajado(s) {
  const raw = String(s ?? "")
    .replace(/\0/g, "")
    .replace(/^\uFEFF/, "")
    .trim();
  if (!raw) return "";
  const solo = raw.replace(/[^0-9A-Fa-f]/g, "");
  if (solo.length >= 4) {
    let h = solo;
    if (h.length % 2 === 1) h = h.slice(0, -1);
    if (h.length >= 4) return normalizarSerialNfc(h);
  }
  const m = raw.match(/[0-9A-Fa-f]{4,24}/);
  return m ? normalizarSerialNfc(m[0]) : normalizarSerialNfc(raw);
}

/**
 * Hex UID (APDU / firmware ACS) o número decimal (lector en modo teclado / wedge).
 * @returns {{ valor: string; tipo: "hex" | "decimal"; hexEquivalente: string | null } | null}
 */
function identificadorDesdeTextoLector(rawLine) {
  const trimmed = String(rawLine ?? "")
    .replace(/\0/g, "")
    .replace(/^\uFEFF/, "")
    .trim();
  if (!trimmed) return null;

  const digitRun = trimmed.replace(/\D/g, "");

  if (
    digitRun.length >= 7 &&
    digitRun.length <= 16 &&
    /^[\d\s]+$/.test(trimmed)
  ) {
    let hexEq = null;
    try {
      hexEq = BigInt(digitRun).toString(16).toUpperCase();
    } catch (_) {}
    return { valor: digitRun, tipo: "decimal", hexEquivalente: hexEq };
  }

  const hex = extraerHexUidRelajado(trimmed);
  if (hex.length >= 4) return { valor: hex, tipo: "hex", hexEquivalente: null };
  return null;
}

/** Últimos bytes recibidos por COM (ayuda si el formato no coincide con lo esperado). */
function actualizarDiagnosticoCom(u8) {
  const el = $("nfc-com-diagnostico");
  if (!el || !u8?.length) return;
  const n = u8.length;
  const take = Math.min(96, n);
  const slice = u8.subarray(n - take, n);
  el.textContent = [...slice]
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");
}

let serialReaderActivo = null;
let serialPortActivo = null;
let serialAbortController = null;
let serialByteBuf = [];
/** @type {ReturnType<typeof setTimeout> | null} */
let serialIdleTimer = null;

/** @type {ReturnType<typeof setInterval> | null} */
let serialAutoPollTimer = null;
/** @type {ReturnType<typeof setInterval> | null} */
let usbAutoPollTimer = null;
let serialSolicitudUidEnCurso = false;
let usbLecturaUidEnCurso = false;
/** Un solo formato por lectura: si no hay bytes, se prueba el siguiente. */
const MODOS_LECTURA_SERIE = ["ccid-uid", "ccid-pn", "escape", "raw", "ascii"];
let serialModoIdx = 0;
let serialModoFijo = false;
let serialPowerOnHecho = false;
let serialBytesRecibidos = 0;
let serialUidAplicado = 0;

/** Contador de secuencia CCID para el puerto COM (independiente de WebUSB). */
let serialCcidSeq = 0;
/** @type {ReturnType<typeof setTimeout> | null} */
let serialGetResponseDebounceTimer = null;

function reiniciarSeqCcidSerie() {
  serialCcidSeq = 0;
}

function nextSerialSeq() {
  serialCcidSeq = (serialCcidSeq + 1) & 0xff;
  return serialCcidSeq;
}

let nfcCapturaGlobalActiva = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let debounceUidTecladoTimer = null;
let uidRellenadoPorCodigo = false;

/** @type {AbortController | null} */
let webNfcScanAbort = null;

function limpiarBuffersSerie() {
  serialByteBuf = [];
  serialModoIdx = 0;
  serialModoFijo = false;
  serialPowerOnHecho = false;
  serialBytesRecibidos = 0;
  if (serialIdleTimer) {
    clearTimeout(serialIdleTimer);
    serialIdleTimer = null;
  }
  if (serialGetResponseDebounceTimer) {
    clearTimeout(serialGetResponseDebounceTimer);
    serialGetResponseDebounceTimer = null;
  }
}

function detenerLecturaAutomaticaCom() {
  if (serialAutoPollTimer != null) {
    clearInterval(serialAutoPollTimer);
    serialAutoPollTimer = null;
  }
}

/** Tras conectar COM: intenta leer la tarjeta de forma periódica sin pulsar botones. */
function iniciarLecturaAutomaticaCom() {
  detenerLecturaAutomaticaCom();
  if (!serialPortActivo?.writable) return;
  void solicitarUidPuertoSerie({ silencioso: true });
  serialAutoPollTimer = setInterval(() => {
    void solicitarUidPuertoSerie({ silencioso: true });
  }, 2800);
}

function detenerLecturaAutomaticaUsb() {
  if (usbAutoPollTimer != null) {
    clearInterval(usbAutoPollTimer);
    usbAutoPollTimer = null;
  }
}

function iniciarLecturaAutomaticaUsb() {
  detenerLecturaAutomaticaUsb();
  if (!usbDeviceActivo || usbBulkOut == null || usbBulkIn == null) return;
  void leerUidLectorWebUsb({ silencioso: true });
  usbAutoPollTimer = setInterval(() => {
    void leerUidLectorWebUsb({ silencioso: true });
  }, 2800);
}

function desactivarCapturaGlobalTeclado() {
  nfcCapturaGlobalActiva = false;
  $("nfc-serial-leido")?.classList.remove("nfc-input-lector-focus");
}

/**
 * @param {string} msg
 * @param {boolean | "error" | "info" | "ok" | "normal"} [estilo]
 * @param {string} [detalle] Texto opcional más pequeño debajo (p. ej. pasos largos de ayuda).
 */
function pintarLector(conectado, detalle) {
  const box = $("nfc-ind-lector");
  const txt = $("nfc-ind-lector-txt");
  const sub = $("nfc-serial-estado");
  const aviso = detalle || (conectado ? "Listo para leer." : "Pulsa Conectar lector.");
  if (box) {
    box.classList.toggle("is-on", conectado);
    box.classList.toggle("is-off", !conectado);
    box.title = aviso;
  }
  if (txt) txt.textContent = conectado ? "Lector conectado" : "Lector desconectado";
  if (sub) sub.textContent = aviso;
}

function fechaLecturaAhora() {
  return new Date().toLocaleString("es-CO", {
    dateStyle: "full",
    timeStyle: "short",
  });
}

function bytesDeHex(hex) {
  const h = String(hex || "").replace(/[^0-9A-Fa-f]/g, "");
  const out = [];
  for (let i = 0; i + 1 < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16));
  return out;
}

function bcdByte(n) {
  const hi = n >> 4;
  const lo = n & 15;
  if (hi > 9 || lo > 9) return null;
  return hi * 10 + lo;
}

function textoDeBytes(bytes) {
  if (!bytes?.length) return "";
  return new TextDecoder("utf-8", { fatal: false })
    .decode(Uint8Array.from(bytes))
    .replace(/\u0000/g, "");
}

function listaBloques(lista) {
  const items = Array.isArray(lista) ? lista : lista ? [lista] : [];
  return items
    .filter((b) => b && b.hex != null)
    .map((b) => ({
      bloque: Number(b.bloque),
      bytes: bytesDeHex(b.hex),
    }))
    .filter((b) => Number.isFinite(b.bloque))
    .sort((a, b) => a.bloque - b.bloque);
}

function describirBloque(bloque, bytes) {
  if (!bytes.length) return "";
  if (bloque === 0 && bytes.length >= 8) {
    const uid = bytes
      .slice(0, 4)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const bcc = bytes[4].toString(16).padStart(2, "0").toUpperCase();
    const atqa = bytes
      .slice(6, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    return "Fábrica: número " + uid + ", control " + bcc + ", ATQA " + atqa;
  }
  if (bloque === 1 && bytes[0] === 0 && bytes[1] === 4 && bytes.length >= 14) {
    const dd = bcdByte(bytes[2]);
    const mm = bcdByte(bytes[3]);
    const aa = bcdByte(bytes[4]);
    const fecha =
      dd != null && mm != null && aa != null && dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12
        ? String(dd).padStart(2, "0") + "/" + String(mm).padStart(2, "0") + "/" + (2000 + aa)
        : "";
    const interno = ((bytes[6] << 16) | (bytes[7] << 8) | bytes[8]) >>> 0;
    const m2 = bcdByte(bytes[10]);
    const a2 = bcdByte(bytes[11]);
    const referencia =
      m2 != null && a2 != null && m2 >= 1 && m2 <= 12
        ? String(m2).padStart(2, "0") + "/" + (2000 + a2)
        : "";
    const partes = [];
    if (fecha) partes.push("fecha " + fecha);
    partes.push("código interno " + interno);
    if (referencia) partes.push("referencia " + referencia);
    partes.push("estado " + bytes[13]);
    return partes.join(", ");
  }
  const plano = textoDeBytes(bytes).replace(/[\r\n]+/g, " ").trim();
  if (plano.length >= 3 && /[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]{3}/.test(plano)) return plano;
  const puestos = [];
  bytes.forEach((b, i) => {
    if (!b) return;
    const letra = b >= 32 && b <= 126 ? " '" + String.fromCharCode(b) + "'" : "";
    puestos.push("posición " + i + " = " + b + letra);
  });
  if (puestos.length && puestos.length <= 4) return puestos.join(", ");
  return "";
}

function descifrarTarjeta(lista) {
  const bloques = listaBloques(lista);
  const lineas = [];
  const campos = [];
  const vistos = new Set();
  const agregar = (etiqueta, valor) => {
    const v = String(valor || "").replace(/\s+/g, " ").trim();
    if (!v) return;
    const clave = etiqueta.toLowerCase();
    if (vistos.has(clave)) return;
    vistos.add(clave);
    campos.push({ etiqueta, valor: v });
  };
  const textoBytes = [];
  let codigo = "";
  for (const b of bloques) {
    if (b.bloque !== 0 && b.bloque !== 1) textoBytes.push(...b.bytes);
    const frase = describirBloque(b.bloque, b.bytes);
    if (frase) lineas.push({ bloque: b.bloque, frase });
    const corto = textoDeBytes(b.bytes).replace(/\u0000/g, "").trim();
    if (!codigo && /^[A-Za-z0-9]{4,16}$/.test(corto)) codigo = corto;
  }
  let completo = textoDeBytes(textoBytes);
  const marcaFicha = completo.lastIndexOf("USER_LOGIN:");
  if (marcaFicha > 0) completo = completo.slice(marcaFicha);
  const login = completo.match(/USER_LOGIN:\s*([^:\r\n]+)/i);
  if (login) agregar("Usuario", login[1]);
  const fechaReg = completo.match(/(20\d{2}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (fechaReg) agregar("Fecha registrada", fechaReg[1] + " " + fechaReg[2]);
  const doid = completo.match(/DOID=([A-Za-z0-9]+)/i);
  if (doid) agregar("ID operador", doid[1]);
  if (/REPDIMAR/i.test(completo)) agregar("Empresa", "REPDIMAR");
  const etiquetas = {
    nombre: "Nombre",
    apellido: "Apellido",
    email: "Correo",
    empresa: "Empresa",
    telefono: "Teléfono",
    documento: "Documento",
    cedula: "Cédula",
    sede: "Sede",
    turno: "Turno",
    licencia: "Licencia",
    direccion: "Dirección",
    ciudad: "Ciudad",
    estado: "Estado",
    contraseña: "Contraseña",
    contrasena: "Contraseña",
    rol: "Rol",
    documentooperador: "Documento operador",
  };
  const re = /([A-Za-zÁÉÍÓÚáéíóúÑñÜü_]{3,})\s*=\s*([^|\r\n]+)/g;
  let hallazgo;
  while ((hallazgo = re.exec(completo))) {
    const cruda = hallazgo[1].toLowerCase();
    if (!etiquetas[cruda]) continue;
    const valor = hallazgo[2].replace(/=+\s*$/, "").trim();
    agregar(etiquetas[cruda], valor);
  }
  const tieneFicha = campos.some((c) => c.etiqueta === "Nombre" || c.etiqueta === "Usuario");
  const lineasVisibles = tieneFicha
    ? lineas.filter((l) => l.bloque === 0 || l.bloque === 1)
    : lineas;
  const idOp = campos.find(
    (c) => c.etiqueta === "ID operador" || c.etiqueta === "Documento operador"
  );
  if (idOp) codigo = idOp.valor;
  const b1 = bloques.find((b) => b.bloque === 1);
  if (b1 && b1.bytes[0] === 0 && b1.bytes[1] === 4) {
    const dd = bcdByte(b1.bytes[2]);
    const mm = bcdByte(b1.bytes[3]);
    const aa = bcdByte(b1.bytes[4]);
    if (dd != null && mm != null && aa != null && dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      agregar(
        "Fecha en tarjeta",
        String(dd).padStart(2, "0") + "/" + String(mm).padStart(2, "0") + "/" + (2000 + aa)
      );
    }
  }
  return { codigo, campos, lineas: lineasVisibles };
}

const CLAVE_TECNICOS_NFC = "repdimar-nfc-tecnicos";

function tecnicoElegido(id) {
  const casilla = document.querySelector(`[data-tecnico="${id}"]`);
  if (!casilla) return true;
  return casilla.checked;
}

function guardarEleccionTecnicos() {
  const elegidos = [...document.querySelectorAll("[data-tecnico]:checked")].map(
    (el) => el.dataset.tecnico
  );
  try {
    localStorage.setItem(CLAVE_TECNICOS_NFC, JSON.stringify(elegidos));
  } catch (_) {}
}

function restaurarEleccionTecnicos() {
  let elegidos = [];
  try {
    elegidos = JSON.parse(localStorage.getItem(CLAVE_TECNICOS_NFC) || "[]");
  } catch (_) {
    elegidos = [];
  }
  if (!Array.isArray(elegidos)) elegidos = [];
  document.querySelectorAll("[data-tecnico]").forEach((el) => {
    el.checked = elegidos.includes(el.dataset.tecnico);
  });
}

function refrescarFilasTecnicas() {
  document.querySelectorAll("[data-tecnico]").forEach((el) => {
    const dd = $(el.dataset.tecnico);
    const fila = dd?.closest(".nfc-datos-fila");
    const texto = String(dd?.textContent || "").trim();
    if (fila) fila.hidden = !texto || !el.checked;
  });
}

function ponerDatoTarjeta(id, valor) {
  const dd = $(id);
  const fila = dd?.closest(".nfc-datos-fila");
  const texto = String(valor || "").trim();
  if (dd) dd.textContent = texto;
  if (fila) fila.hidden = !texto || !tecnicoElegido(id);
}

const FOTO_PERFIL_VACIA =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect fill="#1a1a1a" width="100%" height="100%"/><circle cx="80" cy="62" r="28" fill="#3d8f44"/><rect x="38" y="102" width="84" height="36" rx="16" fill="#3d8f44"/></svg>'
  );

const BLOQUES_FICHA = [
  {
    titulo: "Identidad",
    etiquetas: ["Usuario", "Nombre", "Apellido", "Cédula", "Documento", "Correo", "Teléfono"],
  },
  {
    titulo: "Lugar",
    etiquetas: ["Empresa", "Licencia", "Dirección", "Ciudad", "Sede", "Turno"],
  },
  {
    titulo: "Acceso",
    etiquetas: [
      "Rol",
      "Estado",
      "ID operador",
      "Documento operador",
      "Contraseña",
      "Fecha registrada",
      "Fecha en tarjeta",
    ],
  },
];

let fotoOperarioUrl = "";
let fotoBlobUrl = null;
let fotoCargadaPara = "";
let fotoSolicitud = 0;

function pintarFotoPerfil(url) {
  const src = fotoBlobUrl || url || FOTO_PERFIL_VACIA;
  const vista = $("nfc-perfil-img");
  const previa = $("nfc-op-foto-preview");
  if (vista) vista.src = src;
  if (previa && !fotoBlobUrl) previa.src = src;
}

function filaCampo(etiqueta, valor) {
  const fila = document.createElement("div");
  fila.className = "nfc-datos-fila";
  const dt = document.createElement("dt");
  dt.textContent = etiqueta;
  const dd = document.createElement("dd");
  dd.textContent = valor;
  fila.append(dt, dd);
  return fila;
}

function pintarCamposClaros(campos) {
  const perfil = $("nfc-perfil");
  const cont = $("nfc-datos-claro");
  if (!cont) return;
  cont.replaceChildren();
  const lista = campos || [];
  const usados = new Set();
  for (const bloque of BLOQUES_FICHA) {
    const propios = [];
    for (const etiqueta of bloque.etiquetas) {
      const hallado = lista.find((c) => c.etiqueta === etiqueta);
      if (!hallado || usados.has(hallado.etiqueta)) continue;
      usados.add(hallado.etiqueta);
      propios.push(hallado);
    }
    if (!propios.length) continue;
    const sec = document.createElement("section");
    sec.className = "nfc-bloque-vista";
    const titulo = document.createElement("h4");
    titulo.textContent = bloque.titulo;
    sec.appendChild(titulo);
    for (const c of propios) sec.appendChild(filaCampo(c.etiqueta, c.valor));
    cont.appendChild(sec);
  }
  const resto = lista.filter((c) => !usados.has(c.etiqueta));
  if (resto.length) {
    const sec = document.createElement("section");
    sec.className = "nfc-bloque-vista";
    const titulo = document.createElement("h4");
    titulo.textContent = "Otros";
    sec.appendChild(titulo);
    for (const c of resto) sec.appendChild(filaCampo(c.etiqueta, c.valor));
    cont.appendChild(sec);
  }
  const hayFicha = cont.childElementCount > 0;
  if (perfil) perfil.hidden = !hayFicha;
  if (!hayFicha) {
    fotoOperarioUrl = "";
    fotoCargadaPara = "";
    pintarFotoPerfil("");
    return;
  }
  const id = valorCampoLeido(lista, "Documento operador", "ID operador");
  void cargarFotoOperario(id);
}

async function cargarFotoOperario(id) {
  const clave = String(id || "");
  if (clave && clave === fotoCargadaPara) {
    pintarFotoPerfil(fotoOperarioUrl);
    return;
  }
  const ticket = ++fotoSolicitud;
  fotoCargadaPara = clave;
  fotoOperarioUrl = "";
  if (!clave || !estaRepdimarOnline()) {
    pintarFotoPerfil("");
    return;
  }
  try {
    const snap = await getDoc(doc(db, "operators", clave));
    if (ticket !== fotoSolicitud) return;
    const data = snap.exists() ? snap.data() : {};
    fotoOperarioUrl = String(
      data.fotoUrl || data.fotoURL || data.photoURL || data.photoUrl || data.urlFoto || ""
    ).trim();
    pintarFotoPerfil(fotoOperarioUrl);
  } catch (e) {
    console.error("foto operario:", e);
    if (ticket === fotoSolicitud) pintarFotoPerfil("");
  }
}

function mostrarFotoElegida(file) {
  if (fotoBlobUrl) URL.revokeObjectURL(fotoBlobUrl);
  fotoBlobUrl = file ? URL.createObjectURL(file) : null;
  const previa = $("nfc-op-foto-preview");
  const vista = $("nfc-perfil-img");
  const src = fotoBlobUrl || fotoOperarioUrl || FOTO_PERFIL_VACIA;
  if (previa) previa.src = src;
  if (vista && fotoBlobUrl) vista.src = fotoBlobUrl;
}

async function jpegPerfil(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let w = bmp.width;
  let h = bmp.height;
  const max = 1024;
  if (w > max || h > max) {
    if (w >= h) {
      h = Math.round((h * max) / w);
      w = max;
    } else {
      w = Math.round((w * max) / h);
      h = max;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("No se pudo preparar la foto.");
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("No se pudo preparar la foto."))),
      "image/jpeg",
      0.82
    );
  });
}

function esCuotaStorage(error) {
  const code = String(error?.code || "");
  const msg = String(error?.message || "");
  return code.includes("quota-exceeded") || /quota exceeded/i.test(msg);
}

async function borrarFotosPerfilRepetidas(id) {
  try {
    const lista = await listAll(storageRef(storage, `operators/${id}`));
    await Promise.all(
      lista.items
        .filter((item) => item.name.startsWith("perfil_"))
        .map((item) => deleteObject(item).catch(() => {}))
    );
  } catch (e) {
    console.warn("fotos anteriores:", e);
  }
}

async function liberarFotosRepetidasDelDeposito() {
  try {
    const raiz = await listAll(storageRef(storage, "operators"));
    for (const carpeta of raiz.prefixes) {
      const lista = await listAll(carpeta);
      await Promise.all(
        lista.items
          .filter((item) => item.name.startsWith("perfil_"))
          .map((item) => deleteObject(item).catch(() => {}))
      );
    }
  } catch (e) {
    console.warn("liberar storage:", e);
  }
}

async function fotoCompactaDataUrl(blob) {
  const bmp = await createImageBitmap(blob);
  let w = bmp.width;
  let h = bmp.height;
  const max = 360;
  if (w > max || h > max) {
    if (w >= h) {
      h = Math.round((h * max) / w);
      w = max;
    } else {
      w = Math.round((w * max) / h);
      h = max;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("No se pudo preparar la foto.");
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.62);
}

async function guardarFotoPerfil(id, file) {
  if (!auth.currentUser) {
    throw new Error("Inicia sesión para guardar la foto en el perfil.");
  }
  const blob = await jpegPerfil(file);
  let url = "";
  let enPerfil = false;
  const subir = async () => {
    const refSt = storageRef(storage, `operators/${id}/perfil.jpg`);
    await uploadBytes(refSt, blob, { contentType: "image/jpeg" });
    return getDownloadURL(refSt);
  };
  try {
    await borrarFotosPerfilRepetidas(id);
    url = await subir();
  } catch (e) {
    if (!esCuotaStorage(e)) throw e;
    await liberarFotosRepetidasDelDeposito();
    try {
      url = await subir();
    } catch (reintento) {
      if (!esCuotaStorage(reintento)) throw reintento;
      url = await fotoCompactaDataUrl(blob);
      enPerfil = true;
    }
  }
  await setDoc(doc(db, "operators", id), { fotoUrl: url }, { merge: true });
  fotoOperarioUrl = url;
  if (fotoBlobUrl) {
    URL.revokeObjectURL(fotoBlobUrl);
    fotoBlobUrl = null;
  }
  const input = $("nfc-op-foto");
  if (input) input.value = "";
  pintarFotoPerfil(url);
  return enPerfil;
}

function pintarBloquesTarjeta(lista) {
  const box = $("nfc-datos-bloques");
  const wrap = $("nfc-datos-memoria");
  const info = descifrarTarjeta(lista);
  if (!box || !wrap) return info;
  box.replaceChildren();
  if (!info.lineas.length) {
    wrap.hidden = true;
    return info;
  }
  wrap.hidden = false;
  for (const linea of info.lineas) {
    const p = document.createElement("p");
    p.className = "nfc-bloque";
    p.textContent = "Bloque " + linea.bloque + ": " + linea.frase;
    box.appendChild(p);
  }
  return info;
}

function limpiarDetalleTarjeta() {
  ponerDatoTarjeta("nfc-datos-tipo", "");
  ponerDatoTarjeta("nfc-datos-atqa", "");
  ponerDatoTarjeta("nfc-datos-sak", "");
  ponerDatoTarjeta("nfc-datos-bcc", "");
  ponerDatoTarjeta("nfc-datos-fabricante", "");
  ponerDatoTarjeta("nfc-datos-atr", "");
  ponerDatoTarjeta("nfc-datos-lector", "");
  const codigo = $("nfc-datos-codigo");
  if (codigo) {
    codigo.textContent = "";
    codigo.hidden = true;
  }
  pintarBloquesTarjeta([]);
  pintarCamposClaros([]);
}

function pintarTarjeta(uid, fecha) {
  const box = $("nfc-ind-tarjeta");
  const txt = $("nfc-ind-tarjeta-txt");
  const num = $("nfc-ind-tarjeta-num");
  const datos = $("nfc-datos-numero");
  const fechaEl = $("nfc-datos-fecha");
  const reconocida = Boolean(uid);
  if (box) {
    box.classList.toggle("is-on", reconocida);
    box.classList.toggle("is-wait", !reconocida);
    box.classList.remove("is-off");
    box.title = reconocida ? "Tarjeta " + uid : "Esperando tarjeta";
  }
  if (txt) txt.textContent = reconocida ? "Tarjeta reconocida" : "Esperando tarjeta";
  if (num) num.textContent = reconocida ? String(uid) : "";
  if (datos) datos.textContent = reconocida ? String(uid) : "Sin lectura";
  const guardar = $("nfc-guardar-tarjeta");
  const guardarNum = $("nfc-guardar-numero");
  if (guardarNum) guardarNum.textContent = reconocida ? String(uid) : "";
  if (guardar) guardar.hidden = !reconocida;
  if (reconocida) void revisarTarjetaRegistrada(uid);
  else {
    ticketRegistro += 1;
    registroConsultado = "";
    registroExiste = false;
    const btnGuardar = $("nfc-btn-guardar-inventario");
    if (btnGuardar) btnGuardar.disabled = false;
  }
  if (!reconocida) {
    ultimaLecturaNfc = null;
    limpiarDetalleTarjeta();
    pintarPanelRolTarjeta();
  }
  if (fechaEl) fechaEl.textContent = reconocida && fecha ? "Fecha: " + fecha : "";
}

let ultimaLecturaNfc = null;

/** Catálogo de Firestore `roles`. Si aún no llega, se usa la lista local. */
let catalogoRolesNfc = [];

const ROLES_RESPALDO_NFC = [
  "administrador",
  "operario",
  "conductor",
  "supervisor",
  "recolector",
  "bodega",
  "auxiliar",
];

function etiquetaRolNfc(id) {
  const pretty = {
    administrador: "Administrador",
    operario: "Operario",
    conductor: "Conductor",
    supervisor: "Supervisor",
    recolector: "Recolector",
    bodega: "Bodega",
    auxiliar: "Auxiliar",
  };
  const r = String(id || "");
  return pretty[r] || (r ? r.charAt(0).toUpperCase() + r.slice(1) : "");
}

function etiquetaRolDesdeDocNfc(docId, data) {
  const d = data && typeof data === "object" ? data : {};
  const texto = String(
    d.etiqueta ?? d.Etiqueta ?? d.nombre ?? d.label ?? d.nombreDisplay ?? d.titulo ?? d.descripcion ?? ""
  ).trim();
  return texto || etiquetaRolNfc(docId);
}

function rolesParaSelectNfc() {
  if (catalogoRolesNfc.length > 0) return catalogoRolesNfc;
  return ROLES_RESPALDO_NFC.map((id) => ({ id, label: etiquetaRolNfc(id) }));
}

function aplicarOpcionesRolNfc(valorActual, destino) {
  const sel = destino || $("nfc-op-rol");
  if (!sel) return;
  const lista = rolesParaSelectNfc();
  const act = String(valorActual ?? "").trim();
  const actNorm = act.toLowerCase();
  const coincidencia = lista.find(
    (x) => x.id.toLowerCase() === actNorm || x.label.toLowerCase() === actNorm
  );
  sel.innerHTML = "";
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = "— Seleccionar rol —";
  sel.appendChild(vacio);
  if (act && !coincidencia) {
    const actual = document.createElement("option");
    actual.value = act;
    actual.textContent = act + " (valor actual)";
    sel.appendChild(actual);
  }
  for (const { id, label } of lista) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = label;
    sel.appendChild(o);
  }
  sel.value = coincidencia ? coincidencia.id : act;
}

function aplicarCatalogoRolesNfc(docs) {
  catalogoRolesNfc = docs
    .map((d) => ({
      id: d.id,
      label: etiquetaRolDesdeDocNfc(d.id, d.data()),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  const sel = $("nfc-op-rol");
  if (sel) aplicarOpcionesRolNfc(sel.value, sel);
  firmaOperariosRol = "";
  pintarListaRoles();
  pintarPanelRolTarjeta();
}

async function cargarRolesNfc() {
  if (!estaRepdimarOnline()) return;
  try {
    const snap = await getDocs(collection(db, "roles"));
    aplicarCatalogoRolesNfc(snap.docs);
  } catch (e) {
    console.error("roles:", e);
  }
}

function suscribirRolesNfc() {
  try {
    onSnapshot(
      collection(db, "roles"),
      (snap) => aplicarCatalogoRolesNfc(snap.docs),
      (err) => {
        console.error("roles:", err);
      }
    );
  } catch (e) {
    console.error(e);
  }
  window.addEventListener("repdimar-online-change", (ev) => {
    if (ev.detail?.online) {
      registroConsultado = "";
      void cargarRolesNfc();
      void cargarOperariosRol();
      void revisarTarjetaRegistrada(uidEnLector());
    } else {
      const aviso = $("nfc-rol-aviso");
      if (aviso) aviso.textContent = "Pasa a Online para ver y cambiar los roles.";
    }
  });
  void cargarRolesNfc();
}

let operariosRolNfc = [];
let firmaOperariosRol = "";
const perfilesPorId = new Map();

function etiquetaDeRolNfc(valor) {
  const act = String(valor || "").trim().toLowerCase();
  if (!act) return "";
  const hallado = rolesParaSelectNfc().find(
    (x) => x.id.toLowerCase() === act || x.label.toLowerCase() === act
  );
  return hallado ? hallado.label : String(valor).trim();
}

function rolDesdeDoc(data) {
  return leerRolDocumento(data);
}

function parcheRolOperario(data, rol) {
  return parcheRolDocumento(data, rol);
}

function nombreDesdeDoc(id, data) {
  const d = data || {};
  const nombre = [d.nombre, d.nombres, d.apellido, d.apellidos]
    .map((v) => String(v || "").trim())
    .filter(Boolean);
  const unicos = [];
  for (const parte of nombre) {
    if (!unicos.some((x) => x.toLowerCase() === parte.toLowerCase())) unicos.push(parte);
  }
  return unicos.join(" ") || id;
}

function textoPerfil(data, ...claves) {
  const d = data || {};
  for (const clave of claves) {
    const valor = String(d[clave] || "").trim();
    if (valor) return valor;
  }
  return "";
}

function perfilDesdeDoc(id, data) {
  const d = data || {};
  return {
    id,
    nombre: textoPerfil(d, "nombre", "nombres"),
    apellido: textoPerfil(d, "apellido", "apellidos"),
    cedula: textoPerfil(d, "cedula", "documento"),
    email: textoPerfil(d, "email", "correo"),
    telefono: textoPerfil(d, "telefono", "tel"),
    licencia: textoPerfil(d, "licencia"),
    direccion: textoPerfil(d, "direccion"),
    ciudad: textoPerfil(d, "ciudad"),
    empresa: textoPerfil(d, "empresa") || "REPDIMAR",
    sede: textoPerfil(d, "sede"),
    turno: textoPerfil(d, "turno"),
    rol: rolDesdeDoc(d),
    estado: textoPerfil(d, "estado") || "activo",
    documentoOperador: textoPerfil(d, "documentoOperador") || id,
    contraseña: textoPerfil(d, "contraseña", "contrasena"),
    fotoUrl: textoPerfil(d, "fotoUrl", "fotoURL", "photoURL", "photoUrl", "urlFoto"),
    numeroTarjeta: numeroTarjetaLimpio(d.numeroTarjeta || d.uidTarjeta || d.uidNfc),
    etiqueta: nombreDesdeDoc(id, d),
  };
}

async function aplicarListaOperarios(docs) {
  perfilesPorId.clear();
  const abiertos = [];
  for (const d of docs) {
    abiertos.push({ id: d.id, data: await abrirCampos(d.data() || {}) });
  }
  operariosRolNfc = abiertos
    .map((d) => {
      const data = d.data || {};
      const perfil = perfilDesdeDoc(d.id, data);
      perfilesPorId.set(d.id, perfil);
      return {
        id: d.id,
        nombre: perfil.etiqueta,
        rol: perfil.rol,
        numeroTarjeta: perfil.numeroTarjeta,
        tarjetaBloqueada: data.tarjetaBloqueada === true,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  firmaOperariosRol = "";
  rellenarSelectPerfiles();
  const aviso = $("nfc-rol-aviso");
  if (aviso && operariosRolNfc.length) aviso.textContent = "";
  pintarListaRoles();
  pintarPanelRolTarjeta();
}

async function cargarOperariosRol() {
  if (!estaRepdimarOnline()) {
    const aviso = $("nfc-rol-aviso");
    if (aviso) aviso.textContent = "Pasa a Online para ver y cambiar los roles.";
    return;
  }
  try {
    const snap = await getDocs(collection(db, "operators"));
    await aplicarListaOperarios(snap.docs);
  } catch (e) {
    console.error("operarios:", e);
    const aviso = $("nfc-rol-aviso");
    if (aviso) aviso.textContent = "No se pudieron leer los operarios. Inicia sesión y pasa a Online.";
  }
}

function suscribirOperariosRol() {
  try {
    onSnapshot(
      collection(db, "operators"),
      (snap) => {
        if (snap.metadata?.fromCache && estaRepdimarOnline()) return;
        aplicarListaOperarios(snap.docs);
      },
      (err) => {
        console.error("operarios:", err);
      }
    );
  } catch (e) {
    console.error(e);
  }
  void cargarOperariosRol();
}

function pintarListaRoles() {
  const cont = $("nfc-rol-lista");
  if (!cont) return;
  const consulta = String($("nfc-rol-buscar")?.value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const visibles = operariosRolNfc.filter((o) => {
    if (!consulta) return true;
    const texto = (o.nombre + " " + o.id + " " + o.rol + " " + etiquetaDeRolNfc(o.rol) + " " + o.numeroTarjeta + (o.tarjetaBloqueada ? " bloqueada" : ""))
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    return texto.includes(consulta);
  });
  const firma =
    consulta +
    "|" +
    rolesParaSelectNfc().map((r) => r.id).join(",") +
    "|" +
    visibles.map((o) => o.id + ":" + o.rol + ":" + o.numeroTarjeta + ":" + (o.tarjetaBloqueada ? "1" : "0")).join(",");
  const elegidos = new Map();
  cont.querySelectorAll("select[data-rol-operario]").forEach((sel) => {
    const idOp = sel.dataset.rolOperario || "";
    if (idOp && sel.value !== (sel.dataset.rolBase || "")) elegidos.set(idOp, sel.value);
  });
  const activo = document.activeElement;
  if (activo && cont.contains(activo) && activo.tagName === "SELECT") return;
  if (firma === firmaOperariosRol && cont.childElementCount === visibles.length) return;
  firmaOperariosRol = firma;
  cont.replaceChildren();
  if (!visibles.length) {
    const vacio = document.createElement("p");
    vacio.className = "nfc-roles-ayuda";
    vacio.textContent = operariosRolNfc.length
      ? "Ningún operario coincide con la búsqueda."
      : "Todavía no hay operarios cargados.";
    cont.appendChild(vacio);
    return;
  }
  for (const op of visibles) {
    const fila = document.createElement("div");
    fila.className = "nfc-rol-fila";
    const info = document.createElement("div");
    const nombre = document.createElement("strong");
    nombre.textContent = op.nombre;
    if (op.tarjetaBloqueada) fila.classList.add("is-bloqueada");
    const detalle = document.createElement("span");
    const rolTxt = etiquetaDeRolNfc(op.rol) || "Sin rol";
    const tarjetaTxt = op.numeroTarjeta
      ? "Tarjeta " + op.numeroTarjeta + (op.tarjetaBloqueada ? " bloqueada" : "")
      : "Sin tarjeta";
    detalle.textContent = op.id + " · " + rolTxt + " · " + tarjetaTxt;
    info.append(nombre, detalle);
    const sel = document.createElement("select");
    sel.dataset.rolOperario = op.id;
    sel.dataset.rolBase = op.rol;
    sel.setAttribute("aria-label", "Rol de " + op.nombre);
    aplicarOpcionesRolNfc(elegidos.get(op.id) || op.rol, sel);
    const acciones = document.createElement("div");
    acciones.className = "nfc-rol-acciones";
    acciones.append(
      botonTarjeta("Guardar rol", "guardar-rol", op.id),
      botonTarjeta("Vincular tarjeta", "vincular", op.id),
      botonTarjeta("Desvincular", "desvincular", op.id, "btn-sec"),
      botonTarjeta(op.tarjetaBloqueada ? "Desbloquear" : "Bloquear", "bloquear", op.id, "btn-bloquear")
    );
    fila.append(info, sel, acciones);
    cont.appendChild(fila);
  }
}

function botonTarjeta(texto, accion, id, claseExtra) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btnmnini" + (claseExtra ? " " + claseExtra : "");
  btn.dataset.accionTarjeta = accion;
  btn.dataset.operario = id;
  btn.textContent = texto;
  return btn;
}

function numeroTarjetaLimpio(valor) {
  return String(valor || "")
    .replace(/[^0-9A-Fa-f]/g, "")
    .toUpperCase();
}

function uidEnLector() {
  return numeroTarjetaLimpio(ultimaLecturaNfc?.uid);
}

function operarioPorTarjeta(uid) {
  const num = numeroTarjetaLimpio(uid);
  if (!num) return null;
  return operariosRolNfc.find((o) => o.numeroTarjeta === num) || null;
}

function exigirSesionTarjeta() {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para cambiar la tarjeta.");
  if (!auth.currentUser) throw new Error("Inicia sesión para cambiar la tarjeta.");
}

function refrescarOperarioTarjeta(id, numero, bloqueada) {
  const op = operariosRolNfc.find((o) => o.id === id);
  if (op) {
    op.numeroTarjeta = numero;
    op.tarjetaBloqueada = bloqueada;
  }
  firmaOperariosRol = "";
  pintarListaRoles();
  pintarPanelRolTarjeta();
}

async function registrarInventarioTarjeta(numero, operadorId, operadorNombre, bloqueada) {
  const num = numeroTarjetaLimpio(numero);
  if (!num || !estaRepdimarOnline() || !auth.currentUser) return;
  await setDoc(
    doc(db, "tarjetas", num),
    {
      numero: num,
      operadorId: operadorId || "",
      operadorNombre: operadorNombre || "",
      bloqueada: Boolean(bloqueada),
      actualizadaEn: serverTimestamp(),
    },
    { merge: true }
  );
}

let ticketRegistro = 0;
let registroConsultado = "";
let registroExiste = false;

function aplicarEstadoRegistro(registrada) {
  const aviso = $("nfc-guardar-aviso");
  const btn = $("nfc-btn-guardar-inventario");
  if (aviso) {
    aviso.textContent = registrada
      ? "Esta tarjeta ya está en la base de datos."
      : "Puedes guardar esta tarjeta para verla después como usada o disponible.";
    aviso.classList.toggle("is-registrada", registrada);
  }
  if (btn) btn.disabled = Boolean(registrada);
}

async function revisarTarjetaRegistrada(uid) {
  const num = numeroTarjetaLimpio(uid);
  if (!num) return;
  if (registroConsultado === num) {
    aplicarEstadoRegistro(registroExiste);
    return;
  }
  if (!estaRepdimarOnline() || !auth.currentUser) {
    aplicarEstadoRegistro(false);
    return;
  }
  const ticket = ++ticketRegistro;
  try {
    const snap = await getDoc(doc(db, "tarjetas", num));
    if (ticket !== ticketRegistro || numeroTarjetaLimpio(uidEnLector()) !== num) return;
    registroConsultado = num;
    registroExiste = snap.exists();
    aplicarEstadoRegistro(registroExiste);
  } catch (e) {
    console.warn("tarjeta registrada:", e);
    if (ticket === ticketRegistro) aplicarEstadoRegistro(false);
  }
}

async function guardarTarjetaInventario() {
  exigirSesionTarjeta();
  const num = uidEnLector();
  if (!num) throw new Error("Apoya la tarjeta en el lector para guardarla.");
  if (registroExiste && registroConsultado === num) {
    aplicarEstadoRegistro(true);
    return;
  }
  const previa = await getDoc(doc(db, "tarjetas", num));
  if (previa.exists()) {
    ticketRegistro += 1;
    registroConsultado = num;
    registroExiste = true;
    aplicarEstadoRegistro(true);
    return;
  }
  const datos = camposTarjetaActuales();
  const dueno = operarioPorTarjeta(num);
  const operadorId = dueno?.id || datos.documentoOperador || "";
  const operadorNombre =
    dueno?.nombre || [datos.nombre, datos.apellido].filter(Boolean).join(" ");
  await setDoc(
    doc(db, "tarjetas", num),
    {
      numero: num,
      operadorId,
      operadorNombre,
      bloqueada: dueno?.tarjetaBloqueada === true,
      guardadaEn: serverTimestamp(),
      actualizadaEn: serverTimestamp(),
    },
    { merge: true }
  );
  ticketRegistro += 1;
  registroConsultado = num;
  registroExiste = true;
  aplicarEstadoRegistro(true);
  mensajeEstado("Guardado con éxito.", "ok");
}

function camposDesdePerfil(perfil) {
  return {
    nombre: perfil.nombre || "",
    apellido: perfil.apellido || "",
    cedula: perfil.cedula || "",
    email: perfil.email || "",
    telefono: perfil.telefono || "",
    empresa: perfil.empresa || "REPDIMAR",
    licencia: perfil.licencia || "",
    direccion: perfil.direccion || "",
    ciudad: perfil.ciudad || "",
    sede: perfil.sede || "",
    turno: perfil.turno || "",
    rol: perfil.rol || "",
    estado: perfil.estado || "activo",
    documentoOperador: perfil.documentoOperador || perfil.id,
    contraseña: perfil.contraseña || "",
  };
}

async function perfilParaVincular(id) {
  let perfil = perfilesPorId.get(id);
  if (perfil) return perfil;
  const snap = await getDoc(doc(db, "operators", id));
  if (!snap.exists()) throw new Error("No se encontró el perfil de " + id + ".");
  perfil = perfilDesdeDoc(id, await abrirCampos(snap.data() || {}));
  perfilesPorId.set(id, perfil);
  return perfil;
}

async function vincularTarjetaOperario(id) {
  exigirSesionTarjeta();
  const num = uidEnLector();
  if (!num) throw new Error("Apoya la tarjeta en el lector para vincularla.");
  const perfil = await perfilParaVincular(id);
  const nombre = perfil.etiqueta || id;
  const otro = operariosRolNfc.find((o) => o.id !== id && o.numeroTarjeta === num);
  const avisoOtro = otro ? " Ahora está vinculada a " + otro.nombre + " y pasará a este operario." : "";
  if (
    !window.confirm(
      "¿Vincular la tarjeta " +
        num +
        " a " +
        nombre +
        " y reescribirla con sus datos?" +
        avisoOtro +
        " Los datos actuales de la tarjeta se reemplazan. No la retires."
    )
  ) {
    return;
  }
  mensajeEstado("Reescribiendo la tarjeta con los datos de " + nombre + ". No la retires.", "info");
  await pedirAccionTarjeta("/guardar", camposDesdePerfil(perfil));
  if (otro) {
    await setDoc(
      doc(db, "operators", otro.id),
      { numeroTarjeta: deleteField(), tarjetaBloqueada: deleteField() },
      { merge: true }
    );
    refrescarOperarioTarjeta(otro.id, "", false);
  }
  await setDoc(
    doc(db, "operators", id),
    { numeroTarjeta: num, tarjetaBloqueada: false },
    { merge: true }
  );
  tarjetasAsignadasNfc.add(id + ":" + num);
  if (perfil) perfil.numeroTarjeta = num;
  await registrarInventarioTarjeta(num, id, nombre, false);
  refrescarOperarioTarjeta(id, num, false);
  mensajeEstado("Tarjeta " + num + " vinculada y guardada con los datos de " + nombre + ".", "ok");
}

async function desvincularTarjetaOperario(id) {
  exigirSesionTarjeta();
  const op = operariosRolNfc.find((o) => o.id === id);
  if (!op?.numeroTarjeta) throw new Error("Este operario no tiene tarjeta vinculada.");
  const num = op.numeroTarjeta;
  if (uidEnLector() !== num) {
    throw new Error("Apoya la tarjeta " + num + " en el lector para borrarla antes de desvincular.");
  }
  if (
    !window.confirm(
      "¿Desvincular y borrar todos los datos de la tarjeta " +
        num +
        " de " +
        op.nombre +
        "? Se barre cada bloque de datos varias veces y queda en cero. El número de fábrica se conserva. No retires la tarjeta."
    )
  ) {
    return;
  }
  mensajeEstado("Limpiando todos los bloques de datos. No retires la tarjeta.", "info");
  const data = await pedirAccionTarjeta("/formatear");
  await setDoc(
    doc(db, "operators", id),
    { numeroTarjeta: deleteField(), tarjetaBloqueada: deleteField() },
    { merge: true }
  );
  await registrarInventarioTarjeta(num, "", "", false);
  refrescarOperarioTarjeta(id, "", false);
  mensajeEstado(
    (data.mensaje || "Tarjeta limpia.") + " Desvinculada y disponible para usarla de nuevo.",
    "ok"
  );
}

async function bloquearTarjetaOperario(id) {
  exigirSesionTarjeta();
  const op = operariosRolNfc.find((o) => o.id === id);
  if (!op?.numeroTarjeta) throw new Error("Vincula una tarjeta antes de bloquearla.");
  const bloquear = !op.tarjetaBloqueada;
  if (
    bloquear &&
    !window.confirm("¿Bloquear la tarjeta " + op.numeroTarjeta + "? No podrá usarse hasta desbloquearla.")
  ) {
    return;
  }
  await setDoc(doc(db, "operators", id), { tarjetaBloqueada: bloquear }, { merge: true });
  await registrarInventarioTarjeta(op.numeroTarjeta, id, op.nombre, bloquear);
  refrescarOperarioTarjeta(id, op.numeroTarjeta, bloquear);
  mensajeEstado(bloquear ? "Tarjeta bloqueada." : "Tarjeta desbloqueada.", bloquear ? true : "ok");
}

function camposTarjetaActuales() {
  const lectura = descifrarTarjeta(ultimaLecturaNfc?.bloques);
  const c = lectura.campos;
  return {
    nombre: valorCampoLeido(c, "Nombre"),
    apellido: valorCampoLeido(c, "Apellido"),
    cedula: valorCampoLeido(c, "Cédula", "Documento"),
    email: valorCampoLeido(c, "Correo"),
    telefono: valorCampoLeido(c, "Teléfono"),
    empresa: valorCampoLeido(c, "Empresa") || "REPDIMAR",
    licencia: valorCampoLeido(c, "Licencia"),
    direccion: valorCampoLeido(c, "Dirección"),
    ciudad: valorCampoLeido(c, "Ciudad"),
    sede: valorCampoLeido(c, "Sede"),
    turno: valorCampoLeido(c, "Turno"),
    rol: valorCampoLeido(c, "Rol"),
    estado: valorCampoLeido(c, "Estado") || "activo",
    documentoOperador: valorCampoLeido(c, "Documento operador", "ID operador"),
    contraseña: valorCampoLeido(c, "Contraseña"),
    usuario: valorCampoLeido(c, "Usuario"),
  };
}

function pintarPanelRolTarjeta() {
  const panel = $("nfc-rol-tarjeta");
  if (!panel) return;
  const uid = String(ultimaLecturaNfc?.uid || "")
    .replace(/[^0-9A-Fa-f]/g, "")
    .toUpperCase();
  if (!uid) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const datos = camposTarjetaActuales();
  const uidEl = $("nfc-rol-tarjeta-uid");
  const nombreEl = $("nfc-rol-tarjeta-nombre");
  const actualEl = $("nfc-rol-tarjeta-actual");
  if (uidEl) uidEl.textContent = uid;
  if (nombreEl) {
    const persona = [datos.nombre, datos.apellido].filter(Boolean).join(" ");
    nombreEl.textContent =
      [persona, datos.documentoOperador].filter(Boolean).join(" · ") || "Sin ficha de operario";
  }
  if (actualEl) actualEl.textContent = etiquetaDeRolNfc(datos.rol) || "Sin rol";
  const sel = $("nfc-rol-tarjeta-select");
  if (sel && document.activeElement !== sel) aplicarOpcionesRolNfc(datos.rol, sel);
  const perfil = operariosRolNfc.find((o) => o.id === datos.documentoOperador);
  const perfilEl = $("nfc-rol-perfil-actual");
  const diff = $("nfc-rol-diferencia");
  const rolPerfil = perfil ? perfil.rol : "";
  if (perfilEl) {
    perfilEl.textContent = datos.documentoOperador
      ? etiquetaDeRolNfc(rolPerfil) || "Sin rol"
      : "Sin ID de operario";
  }
  if (diff) {
    const distinto =
      Boolean(datos.documentoOperador) &&
      Boolean(datos.rol || rolPerfil) &&
      datos.rol.toLowerCase() !== rolPerfil.toLowerCase() &&
      etiquetaDeRolNfc(datos.rol).toLowerCase() !== etiquetaDeRolNfc(rolPerfil).toLowerCase();
    diff.hidden = !distinto;
  }
}

const tarjetasAsignadasNfc = new Set();

async function asignarNumeroTarjeta(id, uid) {
  const op = String(id || "").trim();
  const num = String(uid || "")
    .replace(/[^0-9A-Fa-f]/g, "")
    .toUpperCase();
  if (!op || !num || !estaRepdimarOnline() || !auth.currentUser) return;
  const clave = op + ":" + num;
  if (tarjetasAsignadasNfc.has(clave)) return;
  tarjetasAsignadasNfc.add(clave);
  try {
    const ref = doc(db, "operators", op);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const actual = String(snap.data()?.numeroTarjeta || "")
      .replace(/[^0-9A-Fa-f]/g, "")
      .toUpperCase();
    if (actual === num) return;
    await updateDoc(ref, { numeroTarjeta: num });
  } catch (e) {
    tarjetasAsignadasNfc.delete(clave);
    console.warn("numero tarjeta:", e);
  }
}

async function guardarRolOperario(id, rol) {
  if (!rol) throw new Error("Elige un rol de la lista.");
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar el rol.");
  if (!auth.currentUser) throw new Error("Inicia sesión para guardar el rol del operario.");
  const ref = doc(db, "operators", id);
  let actual = null;
  try {
    const snap = await getDocFromServer(ref);
    if (snap.exists()) actual = snap.data() || {};
  } catch (e) {
    console.warn("rol operario:", e);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) actual = snap.data() || {};
    } catch (e2) {
      console.warn("rol operario caché:", e2);
    }
  }
  if (!actual) throw new Error("Ese operario ya no está en la base. No se vuelve a crear.");
  const parche = parcheRolOperario(actual, rol);
  await updateDoc(ref, parche);
  await waitForPendingWrites(db);
  let confirmado = rol;
  try {
    const fresco = await getDocFromServer(ref);
    if (fresco.exists()) confirmado = leerRolDocumento(fresco.data()) || rol;
  } catch (e) {
    console.warn("rol operario confirmación:", e);
  }
  if (confirmado.toLowerCase() !== String(rol).trim().toLowerCase()) {
    throw new Error("Firestore no dejó el rol «" + rol + "» en el operario " + id + ".");
  }
  const op = operariosRolNfc.find((o) => o.id === id);
  if (op) op.rol = confirmado;
  const perfil = perfilesPorId.get(id);
  if (perfil) perfil.rol = confirmado;
  firmaOperariosRol = "";
  pintarListaRoles();
  pintarPanelRolTarjeta();
  anunciarRolOperador(id, confirmado);
  const num = numeroTarjetaLimpio(actual.numeroTarjeta || actual.uidTarjeta || actual.uidNfc || op?.numeroTarjeta);
  if (num) {
    try {
      await setDoc(
        doc(db, "tarjetas", num),
        { numero: num, operadorId: id, rol: confirmado, actualizadaEn: serverTimestamp() },
        { merge: true }
      );
    } catch (e) {
      console.warn("rol tarjeta:", e);
    }
  }
  const datos = camposTarjetaActuales();
  if (uidEnLector() && String(datos.documentoOperador || "").toLowerCase() === String(id).toLowerCase()) {
    try {
      await pedirAccionTarjeta("/guardar", { ...datos, rol: confirmado });
      mensajeEstado("Rol guardado en el perfil y en la tarjeta.", "ok");
    } catch (e) {
      mensajeEstado(
        "Rol guardado en el perfil. La tarjeta no se reescribió: " + (e?.message || "acércala al lector."),
        true
      );
    }
    return;
  }
  mensajeEstado("Rol del operario " + id + " actualizado.", "ok");
}

async function guardarRolEnTarjeta() {
  const rol = String($("nfc-rol-tarjeta-select")?.value || "").trim();
  if (!rol) throw new Error("Elige un rol de la lista.");
  const datos = camposTarjetaActuales();
  if (!datos.nombre && !datos.documentoOperador && !datos.usuario) {
    const sigue = window.confirm(
      "Esta tarjeta no tiene ficha de operario. Guardar el rol reemplaza lo que haya escrito en ella."
    );
    if (!sigue) return;
  }
  mensajeEstado("Guardando el rol en la tarjeta. No la retires.", "info");
  await pedirAccionTarjeta("/guardar", { ...datos, rol });
  await asignarNumeroTarjeta(datos.documentoOperador, ultimaLecturaNfc?.uid);
  mensajeEstado("Rol guardado en la tarjeta.", "ok");
}

async function guardarRolEnPerfilDesdeTarjeta() {
  const datos = camposTarjetaActuales();
  const rol = String($("nfc-rol-tarjeta-select")?.value || "").trim();
  if (!datos.documentoOperador) throw new Error("La tarjeta no tiene ID de operario.");
  await guardarRolOperario(datos.documentoOperador, rol);
}

function valorCampoLeido(campos, ...etiquetas) {
  for (const etiqueta of etiquetas) {
    const hallado = (campos || []).find((c) => c.etiqueta === etiqueta);
    if (hallado?.valor) return hallado.valor;
  }
  return "";
}

function ponerValor(id, valor) {
  const el = $(id);
  if (el) el.value = valor || "";
}

function bloquearEscrituraFormulario() {
  const form = $("nfc-form-operario");
  if (!form) return;
  form.querySelectorAll("input, select, textarea").forEach((el) => {
    if (el.id === "nfc-op-perfil") return;
    if (el instanceof HTMLSelectElement || el.type === "file") el.disabled = true;
    else el.readOnly = true;
  });
}

function rellenarSelectPerfiles() {
  const sel = $("nfc-op-perfil");
  if (!sel) return;
  const actual = sel.value;
  sel.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = "— Seleccionar perfil —";
  sel.appendChild(vacio);
  const lista = [...perfilesPorId.values()].sort((a, b) =>
    a.etiqueta.localeCompare(b.etiqueta, "es")
  );
  for (const perfil of lista) {
    const opcion = document.createElement("option");
    opcion.value = perfil.id;
    opcion.textContent = perfil.etiqueta + " · " + perfil.id;
    sel.appendChild(opcion);
  }
  sel.value = actual && perfilesPorId.has(actual) ? actual : "";
}

function limpiarFormularioPerfil() {
  for (const id of [
    "nfc-op-nombre",
    "nfc-op-apellido",
    "nfc-op-cedula",
    "nfc-op-email",
    "nfc-op-telefono",
    "nfc-op-empresa",
    "nfc-op-licencia",
    "nfc-op-direccion",
    "nfc-op-ciudad",
    "nfc-op-sede",
    "nfc-op-turno",
    "nfc-op-documento",
    "nfc-op-clave",
  ]) {
    ponerValor(id, "");
  }
  aplicarOpcionesRolNfc("");
  ponerValor("nfc-op-empresa", "REPDIMAR");
  ponerValor("nfc-op-estado", "activo");
  pintarFotoPerfil("");
}

function aplicarPerfilSeleccionado(id) {
  const perfil = perfilesPorId.get(id);
  if (!perfil) {
    limpiarFormularioPerfil();
    return;
  }
  ponerValor("nfc-op-nombre", perfil.nombre);
  ponerValor("nfc-op-apellido", perfil.apellido);
  ponerValor("nfc-op-cedula", perfil.cedula);
  ponerValor("nfc-op-email", perfil.email);
  ponerValor("nfc-op-telefono", perfil.telefono);
  ponerValor("nfc-op-empresa", perfil.empresa || "REPDIMAR");
  ponerValor("nfc-op-licencia", perfil.licencia);
  ponerValor("nfc-op-direccion", perfil.direccion);
  ponerValor("nfc-op-ciudad", perfil.ciudad);
  ponerValor("nfc-op-sede", perfil.sede);
  ponerValor("nfc-op-turno", perfil.turno);
  aplicarOpcionesRolNfc(perfil.rol);
  ponerValor("nfc-op-estado", perfil.estado === "inactivo" ? "inactivo" : "activo");
  ponerValor("nfc-op-documento", perfil.documentoOperador || perfil.id);
  ponerValor("nfc-op-clave", perfil.contraseña);
  fotoOperarioUrl = perfil.fotoUrl;
  fotoCargadaPara = perfil.documentoOperador || perfil.id;
  pintarFotoPerfil(perfil.fotoUrl);
}

function perfilIdParaTarjetaActual() {
  const lectura = descifrarTarjeta(ultimaLecturaNfc?.bloques);
  const idTarjeta = valorCampoLeido(lectura.campos, "Documento operador", "ID operador");
  if (idTarjeta && perfilesPorId.has(idTarjeta)) return idTarjeta;
  const uid = uidEnLector();
  if (uid) {
    for (const perfil of perfilesPorId.values()) {
      if (perfil.numeroTarjeta === uid) return perfil.id;
    }
  }
  return "";
}

function abrirEdicionTarjeta() {
  const form = $("nfc-form-operario");
  if (!form) return;
  bloquearEscrituraFormulario();
  rellenarSelectPerfiles();
  const sel = $("nfc-op-perfil");
  const id = perfilIdParaTarjetaActual();
  if (sel) sel.value = id;
  if (id) aplicarPerfilSeleccionado(id);
  else limpiarFormularioPerfil();
  form.hidden = false;
  sel?.focus();
  if (!perfilesPorId.size) {
    mensajeEstado("Pasa a Online e inicia sesión para ver los perfiles existentes.", true);
  }
}

function camposFormularioOperario() {
  const valor = (id) => String($(id)?.value || "").trim();
  return {
    nombre: valor("nfc-op-nombre"),
    apellido: valor("nfc-op-apellido"),
    cedula: valor("nfc-op-cedula"),
    email: valor("nfc-op-email"),
    telefono: valor("nfc-op-telefono"),
    empresa: valor("nfc-op-empresa") || "REPDIMAR",
    licencia: valor("nfc-op-licencia"),
    direccion: valor("nfc-op-direccion"),
    ciudad: valor("nfc-op-ciudad"),
    sede: valor("nfc-op-sede"),
    turno: valor("nfc-op-turno"),
    rol: valor("nfc-op-rol"),
    estado: valor("nfc-op-estado") || "activo",
    documentoOperador: valor("nfc-op-documento"),
    contraseña: valor("nfc-op-clave"),
  };
}

async function pedirAccionTarjeta(ruta, cuerpo) {
  const res = await fetch("http://127.0.0.1:8791" + ruta, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : "{}",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.mensaje || "No se pudo escribir la tarjeta.");
  }
  return data;
}

async function guardarTarjetaOperario(evento) {
  evento?.preventDefault();
  const btn = $("nfc-btn-guardar-tarjeta");
  if (btn) btn.disabled = true;
  mensajeEstado("Guardando en la tarjeta. No la retires.", "info");
  try {
    const idPerfil = String($("nfc-op-perfil")?.value || "").trim();
    if (!idPerfil || !perfilesPorId.has(idPerfil)) {
      throw new Error("Selecciona un perfil existente. Los datos se editan en Usuarios y Operadores.");
    }
    const campos = camposFormularioOperario();
    const data = await pedirAccionTarjeta("/guardar", campos);
    await asignarNumeroTarjeta(campos.documentoOperador, ultimaLecturaNfc?.uid);
    mensajeEstado(data.mensaje || "Tarjeta guardada.", "ok");
    const form = $("nfc-form-operario");
    if (form) form.hidden = true;
  } catch (e) {
    mensajeEstado(e?.message || "No se pudo guardar la tarjeta.", true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function formatearTarjetaOperario() {
  if (!window.confirm("Se barrerán todos los bloques de datos de la tarjeta y quedarán en cero. El número de fábrica se conserva. No retires la tarjeta.")) {
    return;
  }
  const btn = $("nfc-btn-formatear");
  if (btn) btn.disabled = true;
  mensajeEstado("Formateando la tarjeta. No la retires.", "info");
  try {
    const data = await pedirAccionTarjeta("/formatear");
    mensajeEstado(data.mensaje || "Tarjeta formateada.", "ok");
    const form = $("nfc-form-operario");
    if (form) form.hidden = true;
  } catch (e) {
    mensajeEstado(e?.message || "No se pudo formatear la tarjeta.", true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function pintarDatosCompletos(data) {
  ultimaLecturaNfc = data;
  const uid = String(data?.uid || "")
    .replace(/[^0-9A-Fa-f]/g, "")
    .toUpperCase();
  pintarTarjeta(uid, fechaLecturaAhora());
  const lectura = pintarBloquesTarjeta(data?.bloques);
  const codigo = lectura.codigo || "";
  const codigoEl = $("nfc-datos-codigo");
  if (codigoEl) {
    codigoEl.textContent = codigo;
    codigoEl.hidden = !codigo;
  }
  pintarCamposClaros(lectura.campos);
  pintarPanelRolTarjeta();
  void asignarNumeroTarjeta(
    valorCampoLeido(lectura.campos, "Documento operador", "ID operador"),
    uid
  );
  ponerDatoTarjeta("nfc-datos-tipo", data?.tipo);
  ponerDatoTarjeta("nfc-datos-atqa", data?.atqa);
  ponerDatoTarjeta("nfc-datos-sak", data?.sak);
  ponerDatoTarjeta("nfc-datos-bcc", data?.bcc);
  ponerDatoTarjeta("nfc-datos-fabricante", data?.fabricante);
  ponerDatoTarjeta("nfc-datos-atr", data?.atr);
  ponerDatoTarjeta("nfc-datos-lector", data?.lectorNombre);
  const inp = $("nfc-serial-leido");
  if (inp && uid) {
    uidRellenadoPorCodigo = true;
    inp.value = uid;
    requestAnimationFrame(() => {
      uidRellenadoPorCodigo = false;
    });
  }
  serialUidAplicado += 1;
  const dueno = operarioPorTarjeta(uid);
  if (dueno?.tarjetaBloqueada) {
    mensajeEstado("Tarjeta " + uid + " bloqueada. Pertenece a " + dueno.nombre + ".", true);
  } else {
    mensajeEstado("Tarjeta reconocida.", "ok");
  }
}

function mensajeEstado(msg, estilo = false, detalle) {
  const el = $("nfc-estado");
  if (!el) return;
  el.textContent = msg;
  const tipo =
    estilo === true || estilo === "error"
      ? "error"
      : estilo === "info"
        ? "info"
        : estilo === "ok"
          ? "ok"
          : "normal";
  const colors = {
    normal: "#9ec9e8",
    info: "#e8c97a",
    ok: "#9fdf9f",
    error: "#ffaaaa",
  };
  el.style.color = colors[tipo];

  const detEl = $("nfc-estado-detalle");
  if (detEl) {
    if (detalle != null && String(detalle).trim() !== "") {
      detEl.style.display = "block";
      detEl.textContent = detalle;
      detEl.style.color =
        tipo === "error" ? "#ddb0b0" : tipo === "ok" ? "#a8cfa8" : "#999";
    } else {
      detEl.style.display = "none";
      detEl.textContent = "";
    }
  }
}

function aplicarUidDesdeLector(rawLine, origen) {
  const trimmed = String(rawLine ?? "")
    .replace(/\0/g, "")
    .replace(/^\uFEFF/, "")
    .trim();
  const id = identificadorDesdeTextoLector(trimmed);
  if (!id) {
    mensajeEstado("No se reconoció la tarjeta. Déjala apoyada en el lector.", "info");
    return;
  }
  const inp = $("nfc-serial-leido");
  if (inp) {
    uidRellenadoPorCodigo = true;
    inp.value = id.valor;
    requestAnimationFrame(() => {
      uidRellenadoPorCodigo = false;
    });
  }
  limpiarDetalleTarjeta();
  pintarTarjeta(id.valor, fechaLecturaAhora());
  serialUidAplicado += 1;
  mensajeEstado("Tarjeta reconocida.", "ok");
}

function programarIntentoUidDesdeInput() {
  clearTimeout(debounceUidTecladoTimer);
  debounceUidTecladoTimer = setTimeout(() => {
    debounceUidTecladoTimer = null;
    if (uidRellenadoPorCodigo) return;
    const v = $("nfc-serial-leido")?.value ?? "";
    const id = identificadorDesdeTextoLector(v.trim());
    if (!id) return;
    if (id.tipo === "decimal" && id.valor.length < 7) return;
    if (id.tipo === "hex" && id.valor.length < 4) return;
    aplicarUidDesdeLector(v, "hid");
  }, 220);
}

let ultimoGolpeTecladoNfc = 0;

function tecladoAjenoAlLector() {
  const ov = document.getElementById("repdimar-auth-overlay");
  if (ov && !ov.classList.contains("is-hidden")) return true;
  const ae = document.activeElement;
  if (!ae || ae === document.body || ae === document.documentElement) return false;
  if (ae.id === "nfc-serial-leido") return false;
  const tag = ae.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ae.isContentEditable;
}

function onDocumentKeydownCapturaNfc(e) {
  if (!nfcCapturaGlobalActiva || tecladoAjenoAlLector()) return;
  const inp = $("nfc-serial-leido");
  if (!inp) return;

  if (e.key === "Enter") {
    e.preventDefault();
    aplicarUidDesdeLector(inp.value, "hid");
    return;
  }
  if (e.key.length !== 1 || !/[0-9A-Fa-f]/i.test(e.key)) return;

  e.preventDefault();
  const ahora = Date.now();
  if (ahora - ultimoGolpeTecladoNfc > 700) inp.value = "";
  ultimoGolpeTecladoNfc = ahora;
  inp.value += e.key.toUpperCase();
  const parcial = inp.value.replace(/[^0-9A-Fa-f]/g, "");
  if (parcial.length >= 4) {
    const num = $("nfc-datos-numero");
    const txt = $("nfc-ind-tarjeta-txt");
    const box = $("nfc-ind-tarjeta");
    if (num) num.textContent = parcial;
    if (txt) txt.textContent = "Tarjeta reconocida";
    box?.classList.add("is-on");
    box?.classList.remove("is-wait");
  }
  inp.dispatchEvent(new Event("input", { bubbles: true }));
}

function prepararCapturaLectorTecladoUsb() {
  const inp = $("nfc-serial-leido");
  if (!inp) return;
  inp.value = "";
  nfcCapturaGlobalActiva = true;
  inp.classList.add("nfc-input-lector-focus");
  inp.focus({ preventScroll: true });
  mensajeEstado(
    "Modo teclado: pasa la tarjeta; el número solo se rellena por el lector (no escribas en el campo). Si no ves dígitos, usa COM arriba.",
    "info"
  );
}

function actualizarUiWebNfc(escuchando) {
  const btnI = $("nfc-btn-webnfc-iniciar");
  const btnD = $("nfc-btn-webnfc-detener");
  const st = $("nfc-webnfc-estado");
  const ctx = contextoSeguroParaSerial();
  if (btnI) {
    btnI.disabled = escuchando || !hayWebNfc() || !ctx;
  }
  if (btnD) btnD.disabled = !escuchando;
  if (st) {
    if (!hayWebNfc()) {
      st.textContent =
        "Web NFC solo existe en Chrome para Android (con chip NFC). El navegador en Windows no puede usar el NFC del teléfono ni hablar con apps Android; usa COM/teclado aquí o abre esta URL en el móvil.";
    } else if (!ctx) {
      st.textContent = "Web NFC requiere https:// o localhost.";
    } else if (escuchando) {
      st.textContent =
        "Escuchando… Apoya la tarjeta o etiqueta en la zona NFC del teléfono (reverso, cerca de la cámara). Pulsa «Detener» para cancelar.";
    } else {
      st.textContent =
        "Pulsa «Leer con el móvil» y acerca la tarjeta. Se usa el UID o el texto NDEF de la etiqueta.";
    }
  }
}

function textoDesdeRecordNdef(record) {
  if (!record) return "";
  if (record.recordType === "text") {
    const enc = record.encoding || "utf-8";
    try {
      return new TextDecoder(enc).decode(record.data).trim();
    } catch (_) {
      return new TextDecoder().decode(record.data).trim();
    }
  }
  if (record.recordType === "url") {
    try {
      return new TextDecoder().decode(record.data).trim();
    } catch (_) {
      return "";
    }
  }
  if (record.recordType === "mime" && record.mediaType) {
    try {
      return new TextDecoder().decode(record.data).trim();
    } catch (_) {
      return "";
    }
  }
  return "";
}

function valorDesdeLecturaWebNfc(event) {
  const candidatos = [];
  if (event.serialNumber) {
    const sn = String(event.serialNumber).replace(/[\s:.-]/g, "").toUpperCase();
    if (sn.length >= 4) candidatos.push({ v: sn, p: 0 });
  }
  if (event.message?.records?.length) {
    for (const rec of event.message.records) {
      const t = textoDesdeRecordNdef(rec);
      if (t.length >= 1) candidatos.push({ v: t, p: 2 });
      else if (rec.data?.byteLength >= 4 && rec.data.byteLength <= 64) {
        const raw = new Uint8Array(rec.data);
        const h = bytesAHexUpper(raw);
        if (h.length >= 8) candidatos.push({ v: h, p: 5 });
      }
    }
  }
  candidatos.sort((a, b) => a.p - b.p);
  return candidatos.length ? candidatos[0].v : "";
}

function detenerWebNfcSilencioso() {
  try {
    webNfcScanAbort?.abort();
  } catch (_) {}
  webNfcScanAbort = null;
}

async function iniciarLecturaWebNfc() {
  if (!hayWebNfc()) {
    mensajeEstado(
      "Web NFC solo está en Chrome para Android con NFC. En PC no hay API para «protocolo Android» en el navegador.",
      "info",
      "Alternativas en Windows: Virtual COM + lector USB, o modo teclado. O abre esta misma página en el móvil con Chrome."
    );
    return;
  }
  if (!contextoSeguroParaSerial()) {
    mensajeEstado(
      "Web NFC requiere contexto seguro. " + textoAyudaContextoSeguro(),
      true
    );
    return;
  }

  detenerWebNfcSilencioso();
  webNfcScanAbort = new AbortController();
  actualizarUiWebNfc(true);

  const reader = new NDEFReader();
  reader.addEventListener("reading", (event) => {
    const raw = valorDesdeLecturaWebNfc(event);
    if (raw) aplicarUidDesdeLector(raw, "webnfc");
    else {
      mensajeEstado(
        "Etiqueta sin UID visible ni NDEF legible. Prueba otra tarjeta o usa lector COM en PC.",
        "info"
      );
    }
  });
  reader.addEventListener("readingerror", () => {
    mensajeEstado("Error al leer NFC. Vuelve a acercar la etiqueta.", "info");
  });

  try {
    await reader.scan({ signal: webNfcScanAbort.signal });
  } catch (e) {
    if (e?.name !== "AbortError") {
      console.error(e);
      mensajeEstado(e?.message || "No se pudo iniciar Web NFC.", true);
    }
  } finally {
    actualizarUiWebNfc(false);
    webNfcScanAbort = null;
  }
}

function detenerWebNfc() {
  detenerWebNfcSilencioso();
  actualizarUiWebNfc(false);
  mensajeEstado("Lectura NFC del móvil detenida.", "info");
}

// --- WebUSB + CCID (ACR122U sin puerto COM virtual) ---
const FILTROS_WEBUSB_ACS = [{ vendorId: ACS_USB_VENDOR_ID }];

function hayWebUsb() {
  return typeof navigator !== "undefined" && "usb" in navigator;
}

let usbDeviceActivo = null;
let usbBulkOut = null;
let usbBulkIn = null;
let usbInterfaceNum = null;
let usbSeqCounter = 0;

function resetUsbSeq() {
  usbSeqCounter = 0;
}

function nextUsbSeq() {
  usbSeqCounter = (usbSeqCounter + 1) & 0xff;
  return usbSeqCounter;
}

/** @param {USBDevice} device */
function encontrarEndpointsCcid(device) {
  const cfg = device.configuration;
  if (!cfg) return null;
  for (const iface of cfg.interfaces) {
    const alt = iface.alternates?.[0];
    if (!alt || alt.interfaceClass !== 0x0b) continue;
    let bulkOut = null;
    let bulkIn = null;
    for (const ep of alt.endpoints) {
      if (ep.type !== "bulk") continue;
      if (ep.direction === "out") bulkOut = ep.endpointNumber;
      if (ep.direction === "in") bulkIn = ep.endpointNumber;
    }
    if (bulkIn != null && bulkOut != null) {
      return {
        interfaceNumber: iface.interfaceNumber,
        bulkIn,
        bulkOut,
      };
    }
  }
  return null;
}

/** @param {USBInTransferResult} result */
function bufferDesdeTransferIn(result) {
  if (!result?.data) return null;
  const dv = result.data;
  return dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength);
}

function buildCcidXfrBlock(apdu, seq) {
  const L = apdu.length;
  const pkt = new Uint8Array(10 + L);
  pkt[0] = 0x6f;
  pkt[1] = L & 0xff;
  pkt[2] = (L >> 8) & 0xff;
  pkt[3] = (L >> 16) & 0xff;
  pkt[4] = (L >> 24) & 0xff;
  pkt[5] = 0;
  pkt[6] = seq;
  pkt[7] = 0;
  pkt[8] = 0;
  pkt[9] = 0;
  pkt.set(apdu, 10);
  return pkt;
}

function buildCcidEscape(data, seq) {
  const L = data.length;
  const pkt = new Uint8Array(10 + L);
  pkt[0] = 0x6b;
  pkt[1] = L & 0xff;
  pkt[2] = (L >> 8) & 0xff;
  pkt[3] = (L >> 16) & 0xff;
  pkt[4] = (L >> 24) & 0xff;
  pkt[5] = 0;
  pkt[6] = seq & 0xff;
  pkt.set(data, 10);
  return pkt;
}

function uidDesdeRespuestaApdu(abData) {
  if (!abData || abData.length < 4) return null;
  const pn = uidDesdePn532(abData);
  if (pn) return pn;
  const n = abData.length;
  if (n >= 6 && abData[n - 2] === 0x90 && abData[n - 1] === 0x00) {
    const body = abData.slice(0, n - 2);
    const pnBody = uidDesdePn532(body);
    if (pnBody) return pnBody;
    if (body.length >= 4 && body.length <= 10) return bytesAHexUpper(body);
  }
  return null;
}

/** Busca …90 00 al final y toma 4–10 bytes como UID (respaldo si el encabezado CCID falla). */
function buscarUidPatronSw9000(u8) {
  const n = u8.length;
  for (let fin = n - 1; fin >= 5; fin--) {
    if (u8[fin] !== 0x00 || u8[fin - 1] !== 0x90) continue;
    for (const uidLen of [4, 7, 10]) {
      const start = fin - 1 - uidLen;
      if (start < 0) continue;
      const body = u8.slice(start, start + uidLen);
      if (body[0] === 0x80 || body[0] === 0x6f || body[0] === 0x62) continue;
      return bytesAHexUpper(body);
    }
  }
  return null;
}

/** Respuesta PN532 InListPassive target (D5 4B): saca el NFCID de la tarjeta. */
function uidDesdePn532(u8) {
  const n = u8.length;
  for (let i = 0; i + 8 < n; i++) {
    if (u8[i] !== 0xd5 || u8[i + 1] !== 0x4b) continue;
    if (u8[i + 2] < 1) continue;
    let p = i + 4;
    if (p + 4 > n) continue;
    p += 3;
    const idLen = u8[p];
    p += 1;
    if (idLen < 4 || idLen > 10 || p + idLen > n) continue;
    return bytesAHexUpper(u8.slice(p, p + idLen));
  }
  return null;
}

/** El ACR122U avisa solo al apoyar la tarjeta (InAutoPoll, D5 61) y el UID va dentro. */
function uidDesdePn532AutoPoll(u8) {
  const n = u8.length;
  for (let i = 0; i + 10 < n; i++) {
    if (u8[i] !== 0xd5 || u8[i + 1] !== 0x61) continue;
    const nb = u8[i + 2];
    if (nb < 1 || nb > 2) continue;
    let p = i + 3;
    for (let t = 0; t < nb && p + 4 < n; t++) {
      p += 1;
      if (p >= n) break;
      const len = u8[p];
      p += 1;
      if (len < 4 || p + len > n) break;
      const data = u8.subarray(p, p + len);
      p += len;
      if (data.length >= 7) {
        const idLen = data[3];
        if (idLen >= 4 && idLen <= 10 && 4 + idLen <= data.length) {
          return bytesAHexUpper(data.subarray(4, 4 + idLen));
        }
      }
      if (data.length === 7 || data.length === 10 || data.length === 13) {
        return bytesAHexUpper(data.subarray(3));
      }
    }
  }
  return null;
}

/** UID escrito en texto dentro de la trama (por ejemplo 04A1B2C3 o 04A1B2C39000). */
function uidDesdeTextoEnBuffer(u8) {
  let plano = "";
  for (let i = 0; i < u8.length; i++) {
    const b = u8[i];
    const esHex =
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x46) ||
      (b >= 0x61 && b <= 0x66);
    plano += esHex ? String.fromCharCode(b) : " ";
  }
  const compacto = plano.replace(/\s+/g, "").toUpperCase();
  const conEstado = compacto.match(/([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})9000/);
  if (conEstado) return conEstado[1];
  const partes = plano.toUpperCase().split(/\s+/).filter(Boolean);
  for (const p of partes) {
    if (p.length !== 8 && p.length !== 14 && p.length !== 20) continue;
    if (/^0+$/.test(p)) continue;
    return p;
  }
  return null;
}

/** Recorre el buffer buscando bloques RDR_to_PC_DataBlock (0x80) y devuelve cada carga APDU. */
function extraerCargasApduDesdeMensajesCcid(buffer) {
  const u = new Uint8Array(buffer);
  const payloads = [];
  let off = 0;
  while (off + 10 <= u.length) {
    const tipo = u[off];
    if (tipo !== 0x80 && tipo !== 0x81 && tipo !== 0x83) {
      off++;
      continue;
    }
    const dwLen =
      u[off + 1] |
      (u[off + 2] << 8) |
      (u[off + 3] << 16) |
      (u[off + 4] << 24);
    if (dwLen < 0 || dwLen > 65536) {
      off++;
      continue;
    }
    const total = 10 + dwLen;
    if (off + total > u.length) break;
    if (tipo === 0x80 || tipo === 0x83) {
      payloads.push(u.slice(off + 10, off + 10 + dwLen));
    }
    off += total;
  }
  return payloads;
}

function extraerUidDesdeBufferUsbCcid(buffer) {
  if (!buffer || buffer.byteLength === 0) return null;
  const payloads = extraerCargasApduDesdeMensajesCcid(buffer);
  for (const pl of payloads) {
    let id = uidDesdeRespuestaApdu(pl);
    if (id) return id;
    id = intentarUidDesdeBufferAcr(pl);
    if (id) return id;
  }
  const u = new Uint8Array(buffer);
  const auto = uidDesdePn532AutoPoll(u);
  if (auto) return auto;
  const pn = uidDesdePn532(u);
  if (pn) return pn;
  const scan = buscarUidPatronSw9000(u);
  if (scan) return scan;
  const texto = uidDesdeTextoEnBuffer(u);
  if (texto) return texto;
  return null;
}

/** SW1=61 → hay más bytes; SW2 = Le sugerido para GET RESPONSE (PC/SC). */
function apduNecesitaGetResponse(pl) {
  if (!pl || pl.length < 2) return 0;
  const sw1 = pl[pl.length - 2];
  const sw2 = pl[pl.length - 1];
  if (sw1 === 0x61 && sw2 > 0) return sw2;
  return 0;
}

/**
 * Envía APDU vía CCID y obtiene UID; si la respuesta es 61 xx, envía FF C0 GET RESPONSE.
 * @param {USBDevice} device
 */
async function enviarApduCcidYObtenerUid(device, epOut, epIn, apdu) {
  const seq = nextUsbSeq();
  await device.transferOut(epOut, buildCcidXfrBlock(apdu, seq));
  let buf = await transferInCcidAcumulado(device, epIn);
  if (!buf) return null;
  let uid = extraerUidDesdeBufferUsbCcid(buf);
  if (uid) return uid;

  const payloads = extraerCargasApduDesdeMensajesCcid(buf);
  const ultimo = payloads.length ? payloads[payloads.length - 1] : null;
  const leGr = ultimo ? apduNecesitaGetResponse(ultimo) : 0;
  if (leGr > 0 && leGr <= 256) {
    const gr = new Uint8Array([0xff, 0xc0, 0x00, 0x00, leGr]);
    const seq2 = nextUsbSeq();
    await device.transferOut(epOut, buildCcidXfrBlock(gr, seq2));
    buf = await transferInCcidAcumulado(device, epIn);
    if (buf) {
      uid = extraerUidDesdeBufferUsbCcid(buf);
      if (uid) return uid;
    }
  }
  return extraerUidDesdeBufferUsbCcid(buf);
}

async function secuenciaLecturaUidUsb(device, epOut, epIn, conIccPowerOn) {
  if (conIccPowerOn) {
    const seqPow = nextUsbSeq();
    await device.transferOut(
      epOut,
      new Uint8Array([0x62, 0, 0, 0, 0, 0, seqPow])
    );
    await transferInCcidAcumulado(device, epIn);
    await new Promise((r) => setTimeout(r, 120));
  }

  for (const apdu of ORDENES_GET_UID_ACS) {
    const uid = await enviarApduCcidYObtenerUid(device, epOut, epIn, apdu);
    if (uid) return uid;
  }
  return null;
}

/** Algunos lectores parten la respuesta CCID en varios paquetes bulk IN. */
async function transferInCcidAcumulado(device, epIn) {
  const chunks = [];
  for (let k = 0; k < 10; k++) {
    const res = await device.transferIn(epIn, 512);
    if (res.status !== "ok") break;
    const buf = bufferDesdeTransferIn(res);
    if (!buf || new Uint8Array(buf).length === 0) break;
    const u = new Uint8Array(buf);
    chunks.push(u);
    if (u.length < 512) break;
  }
  if (!chunks.length) return null;
  if (chunks.length === 1) return chunks[0].buffer;
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out.buffer;
}

function actualizarUiWebUsb(conectado) {
  const btnC = $("nfc-btn-webusb-conectar");
  const btnL = $("nfc-btn-webusb-leer");
  const btnD = $("nfc-btn-webusb-desconectar");
  const st = $("nfc-webusb-estado");

  if (btnC) {
    btnC.disabled = conectado || !hayWebUsb();
    btnC.title = !hayWebUsb()
      ? "Usa Chrome o Edge con HTTPS o localhost"
      : "";
  }
  if (btnL) btnL.disabled = !conectado;
  if (btnD) btnD.disabled = !conectado;

  if (st) st.textContent = conectado ? "USB listo." : "";

  if (conectado) {
    iniciarLecturaAutomaticaUsb();
    pintarLector(true, "Acerca la tarjeta.");
  } else {
    detenerLecturaAutomaticaUsb();
    if (!serialPortActivo) {
      pintarLector(false, "Pulsa Conectar lector.");
      pintarTarjeta("");
    }
  }
}

async function desconectarWebUsb() {
  if (usbDeviceActivo != null && usbInterfaceNum != null) {
    try {
      await usbDeviceActivo.releaseInterface(usbInterfaceNum);
    } catch (_) {}
  }
  usbInterfaceNum = null;
  usbBulkOut = null;
  usbBulkIn = null;
  if (usbDeviceActivo != null) {
    try {
      await usbDeviceActivo.close();
    } catch (_) {}
  }
  usbDeviceActivo = null;
  actualizarUiWebUsb(false);
}

/**
 * @param {{ silencioso?: boolean }} [opts]
 * En modo silencioso (sondeo automático) no se spamean mensajes si no hay tarjeta.
 */
async function leerUidLectorWebUsb(opts = {}) {
  const silencioso = opts.silencioso === true;
  if (usbLecturaUidEnCurso) return;

  if (!usbDeviceActivo || usbBulkOut == null || usbBulkIn == null) {
    if (!silencioso) {
      mensajeEstado("Primero pulsa «Conectar lector ACS (USB)».", "info");
    }
    return;
  }
  if (!contextoSeguroParaSerial()) {
    if (!silencioso) {
      mensajeEstado(
        "La lectura USB requiere contexto seguro. " + textoAyudaContextoSeguro(),
        true
      );
    }
    return;
  }

  usbLecturaUidEnCurso = true;
  try {
    let uid = await secuenciaLecturaUidUsb(
      usbDeviceActivo,
      usbBulkOut,
      usbBulkIn,
      false
    );
    if (!uid) {
      uid = await secuenciaLecturaUidUsb(
        usbDeviceActivo,
        usbBulkOut,
        usbBulkIn,
        true
      );
    }
    if (uid) {
      aplicarUidDesdeLector(uid, "usb");
      return;
    }

    if (!silencioso) {
      mensajeEstado(
        "No se obtuvo el UID. Apoya la tarjeta ISO14443 (MIFARE u otra) sobre el lector y pulsa otra vez «Leer UID». Si usas otra tecnología, puede que este comando no aplique.",
        "info"
      );
    }
  } catch (e) {
    console.error(e);
    const code = e?.name || "";
    if (code === "SecurityError") {
      if (!silencioso) mensajeSecurityErrorOperacionUsb();
    } else if (!silencioso) {
      mensajeEstado(e?.message || String(e), true);
    }
  } finally {
    usbLecturaUidEnCurso = false;
  }
}

async function conectarLectorWebUsb() {
  if (!hayWebUsb()) {
    mensajeEstado("Este navegador no soporta WebUSB.", true);
    return;
  }
  if (!contextoSeguroParaSerial()) {
    mensajeEstado(
      "WebUSB necesita contexto seguro. " + textoAyudaContextoSeguro(),
      true
    );
    return;
  }

  await desconectarWebUsb();
  await desconectarLectorPuertoSerie();

  try {
    const device = await navigator.usb.requestDevice({
      filters: FILTROS_WEBUSB_ACS,
    });
    await device.open();
    await device.selectConfiguration(1);

    const ep = encontrarEndpointsCcid(device);
    if (!ep) {
      throw new Error(
        "No hay interfaz CCID (clase 0x0B). ¿Está conectado un lector ACS?"
      );
    }

    await device.claimInterface(ep.interfaceNumber);
    usbInterfaceNum = ep.interfaceNumber;
    usbBulkOut = ep.bulkOut;
    usbBulkIn = ep.bulkIn;
    usbDeviceActivo = device;
    resetUsbSeq();

    actualizarUiWebUsb(true);
    mensajeEstado(
      "Lector USB listo. Lectura automática activa; acerca la tarjeta (o pulsa «Leer UID»).",
      "ok"
    );
  } catch (e) {
    console.error(e);
    await desconectarWebUsb();
    const code = e?.name || "";
    if (code === "NotFoundError") {
      mensajeEstado(
        "Cancelaste o no hay ningún dispositivo ACS en el USB.",
        "info"
      );
    } else if (code === "SecurityError") {
      mensajeSecurityErrorOperacionUsb();
    } else {
      mensajeEstado(
        e?.message ||
          "No se pudo usar el USB. En Windows el driver CCID suele bloquear WebUSB: instala Virtual COM y usa el método de arriba.",
        true
      );
    }
  }
}

async function desconectarLectorWebUsbClick() {
  await desconectarWebUsb();
  mensajeEstado("Lector USB desconectado.", "info");
}

function actualizarUiPuertoSerie(conectado) {
  const btnC = $("nfc-btn-serial-conectar");
  const btnD = $("nfc-btn-serial-desconectar");
  const btnUid = $("nfc-btn-serial-solicitar-uid");
  const baud = $("nfc-serial-baud");
  const filtroAcs = $("nfc-filtro-acs");
  const st = $("nfc-serial-estado");

  if (btnC) {
    btnC.disabled = conectado || !hayWebSerial();
    btnC.title = !hayWebSerial()
      ? "Usa Chrome o Edge con HTTPS o localhost"
      : "";
  }
  if (btnD) btnD.disabled = !conectado;
  if (btnUid) btnUid.disabled = !conectado || !hayWebSerial();
  if (baud) baud.disabled = conectado;
  if (filtroAcs) filtroAcs.disabled = conectado;

  if (conectado) {
    reiniciarSeqCcidSerie();
    iniciarLecturaAutomaticaCom();
    pintarLector(true, "Acerca la tarjeta.");
  } else {
    detenerLecturaAutomaticaCom();
    if (!usbDeviceActivo) {
      pintarLector(false, hayWebSerial() ? "Pulsa Conectar lector." : "Usa Chrome o Edge.");
      pintarTarjeta("");
    }
  }

  if (st && conectado) st.textContent = "Acerca la tarjeta.";
}

/** Evita cortar por CR/LF dentro de tramas CCID binarias del Virtual COM. */
function serialBufPareceRespuestaBinaria() {
  const n = serialByteBuf.length;
  if (n < 6) return false;
  if (serialByteBuf.some((b) => b === 0x80)) return true;
  let ctl = 0;
  for (let i = 0; i < n; i++) {
    const b = serialByteBuf[i];
    if (b < 0x20 && b !== 9 && b !== 10 && b !== 13) ctl++;
  }
  return ctl >= 2;
}

/**
 * Intenta sacar UID del buffer acumulado (igual que WebUSB: mensajes CCID 0x80 + APDU; también crudo 90 00).
 * @returns {boolean} true si ya aplicó UID y vació buffer
 */
function intentarExtraerUidDesdeBufferSerieAcumulado() {
  if (serialByteBuf.length < 4) return false;
  const u8 = new Uint8Array(serialByteBuf);
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

  let uid = extraerUidDesdeBufferUsbCcid(ab);
  if (!uid) uid = uidDesdeRespuestaApdu(u8);
  if (!uid) uid = buscarUidPatronSw9000(u8);
  if (!uid) uid = intentarUidDesdeBufferAcr(u8);
  if (!uid) return false;
  serialByteBuf.length = 0;
  clearTimeout(serialIdleTimer);
  serialIdleTimer = null;
  aplicarUidDesdeLector(uid, "com");
  return true;
}

/** SW2 de respuesta 61 xx → hay más datos (GET RESPONSE), igual que en WebUSB. */
function detectarLeGetResponseEnBufferSerie() {
  if (serialByteBuf.length < 4) return 0;
  const u8 = new Uint8Array(serialByteBuf);
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  const payloads = extraerCargasApduDesdeMensajesCcid(ab);
  for (let i = payloads.length - 1; i >= 0; i--) {
    const le = apduNecesitaGetResponse(payloads[i]);
    if (le > 0) return le;
  }
  const n = u8.length;
  if (n >= 2 && u8[n - 2] === 0x61 && u8[n - 1] > 0) return u8[n - 1];
  return 0;
}

async function enviarGetResponseSerie(le) {
  const port = serialPortActivo;
  if (!port?.writable || le <= 0 || le > 255) return;
  const modo = MODOS_LECTURA_SERIE[serialModoIdx] || "ccid-uid";
  const usarCcid = modo !== "raw" && modo !== "ascii";
  try {
    const apdu = new Uint8Array([0xff, 0xc0, 0x00, 0x00, le]);
    const out = usarCcid ? buildCcidXfrBlock(apdu, nextSerialSeq()) : apdu;
    const writer = port.writable.getWriter();
    try {
      await writer.write(out);
    } finally {
      writer.releaseLock();
    }
  } catch (e) {
    console.warn("[nfc-serial-gr]", e);
  }
}

function programarGetResponseSi61xx() {
  const le = detectarLeGetResponseEnBufferSerie();
  if (le <= 0) return;
  clearTimeout(serialGetResponseDebounceTimer);
  serialGetResponseDebounceTimer = setTimeout(() => {
    serialGetResponseDebounceTimer = null;
    void enviarGetResponseSerie(le);
  }, 60);
}

function procesarChunkPuertoSerie(chunk) {
  const bytes = new Uint8Array(chunk);
  serialBytesRecibidos += bytes.length;
  serialByteBuf.push(...bytes);
  actualizarDiagnosticoCom(new Uint8Array(serialByteBuf));

  if (intentarExtraerUidDesdeBufferSerieAcumulado()) return;

  programarGetResponseSi61xx();

  if (!serialBufPareceRespuestaBinaria()) {
    while (true) {
      const iLf = serialByteBuf.indexOf(10);
      const iCr = serialByteBuf.indexOf(13);
      let cut = -1;
      if (iLf >= 0 && iCr >= 0) cut = Math.min(iLf, iCr);
      else if (iLf >= 0) cut = iLf;
      else if (iCr >= 0) cut = iCr;
      if (cut < 0) break;

      const linePart = serialByteBuf.splice(0, cut);
      while (
        serialByteBuf.length &&
        (serialByteBuf[0] === 10 || serialByteBuf[0] === 13)
      ) {
        serialByteBuf.shift();
      }

      const txt = new TextDecoder().decode(new Uint8Array(linePart)).trim();
      if (txt.length >= 4 && /^[\x09\x0a\x0d\x20-\x7E]+$/.test(txt)) {
        aplicarUidDesdeLector(txt, "com");
      }
    }
  }

  if (intentarExtraerUidDesdeBufferSerieAcumulado()) return;

  clearTimeout(serialIdleTimer);
  serialIdleTimer = setTimeout(() => {
    serialIdleTimer = null;
    if (serialByteBuf.length < 4) return;

    const u8 = new Uint8Array(serialByteBuf);
    const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    let uid = extraerUidDesdeBufferUsbCcid(ab);
    if (!uid) uid = intentarUidDesdeBufferAcr(u8);
    serialByteBuf.length = 0;

    if (uid) aplicarUidDesdeLector(uid, "com");
  }, 700);
}

/**
 * Una sola orden por intento. El ACR122U se pierde si le llegan varias a la vez.
 * @param {WritableStreamDefaultWriter<Uint8Array>} writer
 * @param {string} modo
 */
async function escribirOrdenLecturaSerie(writer, modo) {
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const getUid = new Uint8Array([0xff, 0xca, 0x00, 0x00, 0x00]);
  const pn532 = new Uint8Array([0xff, 0x00, 0x00, 0x00, 0x04, 0xd4, 0x4a, 0x01, 0x00]);
  const modoCcid = modo === "ccid-uid" || modo === "ccid-pn" || modo === "escape";
  if (modoCcid && !serialPowerOnHecho) {
    await writer.write(new Uint8Array([0x62, 0, 0, 0, 0, 0, nextSerialSeq(), 0, 0, 0]));
    serialPowerOnHecho = true;
    await pausa(120);
  }
  if (modo === "ccid-pn") {
    await writer.write(buildCcidXfrBlock(pn532, nextSerialSeq()));
    return;
  }
  if (modo === "escape") {
    await writer.write(buildCcidEscape(new Uint8Array([0xd4, 0x4a, 0x01, 0x00]), nextSerialSeq()));
    return;
  }
  if (modo === "raw") {
    await writer.write(getUid);
    return;
  }
  if (modo === "ascii") {
    await writer.write(new TextEncoder().encode("FFCA000000\r\n"));
    return;
  }
  await writer.write(buildCcidXfrBlock(getUid, nextSerialSeq()));
}

/**
 * Muchos Virtual COM del ACR122U no envían el UID solo al acercar la tarjeta:
 * hay que mandar el APDU GET DATA (UID). Respuesta suele llegar por el mismo puerto en binario.
 * @param {{ silencioso?: boolean }} [opts]
 */
async function solicitarUidPuertoSerie(opts = {}) {
  const silencioso = opts.silencioso === true;
  if (serialSolicitudUidEnCurso) return;

  const port = serialPortActivo;
  if (!port?.writable) {
    if (!silencioso) {
      mensajeEstado(
        "Conecta antes el puerto COM con «Seleccionar lector y conectar».",
        "info"
      );
    }
    return;
  }

  serialSolicitudUidEnCurso = true;
  const uidAlInicio = serialUidAplicado;
  try {
    if (!silencioso) mensajeEstado("Leyendo. Deja la tarjeta sobre el lector.", "info");
    const rondas = silencioso || serialModoFijo ? 1 : MODOS_LECTURA_SERIE.length;
    let elLectorRespondio = false;
    for (let r = 0; r < rondas; r++) {
      const modo = MODOS_LECTURA_SERIE[serialModoIdx] || "ccid-uid";
      const marcaBytes = serialBytesRecibidos;
      const writer = port.writable.getWriter();
      try {
        await escribirOrdenLecturaSerie(writer, modo);
      } finally {
        writer.releaseLock();
      }
      await new Promise((res) => setTimeout(res, 520));
      if (serialUidAplicado > uidAlInicio) {
        serialModoFijo = true;
        elLectorRespondio = true;
        break;
      }
      if (serialBytesRecibidos > marcaBytes) elLectorRespondio = true;
      if (!serialModoFijo) {
        serialModoIdx = (serialModoIdx + 1) % MODOS_LECTURA_SERIE.length;
      }
    }
    if (!silencioso && serialUidAplicado === uidAlInicio) {
      mensajeEstado(
        elLectorRespondio
          ? "El lector responde. Deja la tarjeta apoyada y espera el número."
          : "El lector no respondió. Deja la tarjeta puesta y pulsa Leer tarjeta.",
        elLectorRespondio ? "info" : true
      );
    }
  } catch (e) {
    console.error(e);
    if (!silencioso) mensajeEstado(e?.message || String(e), true);
  } finally {
    serialSolicitudUidEnCurso = false;
  }
}

async function bucleLecturaPuertoSerie(port, signal) {
  const reader = port.readable.getReader();
  serialReaderActivo = reader;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value?.length) procesarChunkPuertoSerie(value);
    }
  } catch (e) {
    const ok =
      signal.aborted || e?.name === "AbortError" || e?.name === "NetworkError";
    if (!ok) console.warn("[nfc-serial]", e);
  } finally {
    try {
      reader.releaseLock();
    } catch (_) {}
    if (serialReaderActivo === reader) serialReaderActivo = null;
    limpiarBuffersSerie();
    if (serialPortActivo === port) {
      serialPortActivo = null;
      serialAbortController = null;
      actualizarUiPuertoSerie(false);
    }
  }
}

/**
 * Abre un puerto ya concedido a este origen (sin cuadro de diálogo).
 * @param {SerialPort} port
 */
async function abrirPuertoSerialDirecto(port) {
  if (!hayWebSerial()) return;
  if (!contextoSeguroParaSerial()) {
    mensajeEstado(
      "Puerto serie necesita contexto seguro. " + textoAyudaContextoSeguro(),
      true
    );
    return;
  }

  await desconectarWebUsb();
  await desconectarLectorPuertoSerie();
  serialAbortController = new AbortController();
  const signal = serialAbortController.signal;

  try {
    const baud = Number($("nfc-serial-baud")?.value || "9600");
    await abrirPuertoSerialIntentar(port, baud);
    serialPortActivo = port;
    actualizarUiPuertoSerie(true);
    mensajeEstado("Lector conectado.", "ok");
    void bucleLecturaPuertoSerie(port, signal);
    void refrescarPuertosAutorizadosUi();
  } catch (e) {
    console.error(e);
    if (e?.name === "SecurityError") {
      mensajeEstado(
        "Permiso denegado o página no segura. " + textoAyudaContextoSeguro(),
        true
      );
    } else {
      const { corto, detalle } = mensajeErrorAperturaPuertoSerie(e);
      mensajeEstado(corto, true, detalle || undefined);
    }
    serialPortActivo = null;
    serialAbortController = null;
    actualizarUiPuertoSerie(false);
  }
}

async function refrescarPuertosAutorizadosUi() {
  const wrap = $("nfc-puertos-guardados");
  const list = $("nfc-puertos-guardados-list");
  if (!list || !hayWebSerial() || typeof navigator.serial.getPorts !== "function") {
    if (wrap) wrap.style.display = "none";
    return;
  }

  let ports = [];
  try {
    ports = await navigator.serial.getPorts();
  } catch {
    if (wrap) wrap.style.display = "none";
    return;
  }

  list.innerHTML = "";
  if (!ports.length) {
    if (wrap) wrap.style.display = "none";
    return;
  }

  if (wrap) wrap.style.display = "block";
  ports.forEach((port, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btnmnini btn-sec";
    btn.textContent = `Usar puerto autorizado ${i + 1}`;
    btn.addEventListener("click", () => void abrirPuertoSerialDirecto(port));
    list.appendChild(btn);
  });
}

async function conectarLectorPuertoSerie() {
  if (!hayWebSerial()) {
    mensajeEstado(
      "Este navegador no soporta Web Serial. Usa Chrome o Edge actualizado.",
      true
    );
    return;
  }
  if (!contextoSeguroParaSerial()) {
    mensajeEstado(
      "Web Serial necesita contexto seguro. " + textoAyudaContextoSeguro(),
      true
    );
    return;
  }

  await desconectarWebUsb();
  await desconectarLectorPuertoSerie();

  serialAbortController = new AbortController();
  const signal = serialAbortController.signal;

  try {
    /** Solo si el usuario marca el checkbox: filtro ACS. Por defecto se listan TODOS los COM. */
    const soloAcs = $("nfc-filtro-acs")?.checked === true;
    const port = soloAcs
      ? await navigator.serial.requestPort({
          filters: [{ usbVendorId: ACS_USB_VENDOR_ID }],
        })
      : await navigator.serial.requestPort();

    const baud = Number($("nfc-serial-baud")?.value || "9600");
    await abrirPuertoSerialIntentar(port, baud);
    serialPortActivo = port;
    actualizarUiPuertoSerie(true);
    mensajeEstado("Lector conectado.", "ok");
    void bucleLecturaPuertoSerie(port, signal);
    void refrescarPuertosAutorizadosUi();
  } catch (e) {
    const code = e?.name || "";
    if (code === "NotFoundError") {
      mensajeEstado(
        "Sin puerto elegible: lista vacía, cancelaste, o no hay COM en Windows.",
        "info",
        "Chrome solo muestra COM (no el lector CCID «plano»). Instala ACS Virtual COM si no tienes COMx. Desmarca «Solo ACS» si el cuadro salió vacío. Revisa el Administrador de dispositivos. Si tu lector actúa como teclado USB, más abajo usa «Lector en modo teclado»."
      );
    } else if (code === "SecurityError") {
      mensajeEstado(
        "Permiso denegado o página no segura. " + textoAyudaContextoSeguro(),
        true
      );
    } else if (code !== "AbortError") {
      console.error(e);
      const { corto, detalle } = mensajeErrorAperturaPuertoSerie(e);
      mensajeEstado(corto, true, detalle || undefined);
    }
    serialPortActivo = null;
    serialAbortController = null;
    actualizarUiPuertoSerie(false);
  }
}

async function desconectarLectorPuertoSerie() {
  limpiarBuffersSerie();
  serialAbortController?.abort();
  serialAbortController = null;

  try {
    await serialReaderActivo?.cancel();
  } catch (_) {}
  serialReaderActivo = null;

  try {
    await serialPortActivo?.close();
  } catch (_) {}
  serialPortActivo = null;

  actualizarUiPuertoSerie(false);
  void refrescarPuertosAutorizadosUi();
}

const URL_PUENTE_LECTOR = "http://127.0.0.1:8791/uid";
let puenteLectorTimer = null;
let puenteUidMostrado = "";
let puenteFirma = "";

let puenteLectorVisto = false;
let puenteAvisoOfflineHecho = false;

function iniciarPuenteLector() {
  if (puenteLectorTimer != null) return;
  const tick = async () => {
    try {
      const ctrl = new AbortController();
      const espera = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(URL_PUENTE_LECTOR, {
        cache: "no-store",
        signal: ctrl.signal,
      });
      clearTimeout(espera);
      if (!res.ok) return;
      const data = await res.json();
      puenteLectorVisto = true;
      puenteAvisoOfflineHecho = false;
      const elPuente = $("nfc-puente-estado");
      if (elPuente) {
        elPuente.hidden = false;
        elPuente.textContent = data?.lector
          ? "Puente local activo · lector detectado por Windows."
          : "Puente local activo · acerca la tarjeta al ACR122U.";
        elPuente.classList.add("is-on");
        elPuente.classList.remove("is-off");
      }
      if (!data?.lector) return;
      if (!serialPortActivo && !usbDeviceActivo) {
        pintarLector(true, data.uid ? "Tarjeta en el lector." : "Acerca la tarjeta.");
      }
      const uid = String(data.uid || "")
        .replace(/[^0-9A-Fa-f]/g, "")
        .toUpperCase();
      if (!uid) {
        if (puenteFirma) {
          puenteFirma = "";
          puenteUidMostrado = "";
          pintarTarjeta("");
        }
        return;
      }
      const firma = JSON.stringify({
        uid,
        codigo: data.codigo || "",
        tipo: data.tipo || "",
        bloques: data.bloques || [],
      });
      if (firma === puenteFirma) return;
      puenteFirma = firma;
      puenteUidMostrado = uid;
      if (data.tipo || data.codigo || (data.bloques && data.bloques.length)) {
        pintarDatosCompletos(data);
      } else {
        aplicarUidDesdeLector(uid, "pcsc");
      }
    } catch (_) {
      const elPuente = $("nfc-puente-estado");
      if (elPuente && !serialPortActivo && !usbDeviceActivo) {
        elPuente.hidden = false;
        elPuente.classList.add("is-off");
        elPuente.classList.remove("is-on");
        elPuente.textContent =
          "Puente local apagado. En este PC ejecuta iniciar-lector.bat (requiere Node.js) y deja la ventana abierta.";
        if (!puenteAvisoOfflineHecho && !puenteLectorVisto) {
          puenteAvisoOfflineHecho = true;
        }
      }
    }
  };
  void tick();
  puenteLectorTimer = setInterval(() => void tick(), 700);
}

function init() {
  pintarFotoPerfil("");
  restaurarEleccionTecnicos();
  document.querySelectorAll("[data-tecnico]").forEach((el) => {
    el.addEventListener("change", () => {
      guardarEleccionTecnicos();
      refrescarFilasTecnicas();
    });
  });
  aplicarOpcionesRolNfc("");
  aplicarOpcionesRolNfc("", $("nfc-rol-tarjeta-select"));
  suscribirRolesNfc();
  suscribirOperariosRol();
  $("nfc-rol-buscar")?.addEventListener("input", () => {
    firmaOperariosRol = "";
    pintarListaRoles();
  });
  $("nfc-rol-lista")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-accion-tarjeta]");
    if (!btn) return;
    const id = btn.dataset.operario || "";
    const accion = btn.dataset.accionTarjeta;
    const fila = btn.closest(".nfc-rol-fila");
    const rolElegido = fila?.querySelector("select")?.value || "";
    const tarea =
      accion === "guardar-rol"
        ? guardarRolOperario(id, rolElegido)
        : accion === "vincular"
          ? vincularTarjetaOperario(id)
          : accion === "desvincular"
            ? desvincularTarjetaOperario(id)
            : bloquearTarjetaOperario(id);
    void tarea.catch((e) => mensajeEstado(e?.message || "No se pudo cambiar la tarjeta.", true));
  });
  $("nfc-rol-guardar-tarjeta")?.addEventListener("click", () => {
    void guardarRolEnTarjeta().catch((e) => mensajeEstado(e?.message || "No se pudo guardar el rol.", true));
  });
  $("nfc-rol-guardar-perfil")?.addEventListener("click", () => {
    void guardarRolEnPerfilDesdeTarjeta().catch((e) =>
      mensajeEstado(e?.message || "No se pudo guardar el rol.", true)
    );
  });
  $("nfc-op-perfil")?.addEventListener("change", (ev) => {
    aplicarPerfilSeleccionado(String(ev.target.value || ""));
  });
  bloquearEscrituraFormulario();
  $("nfc-btn-serial-conectar")?.addEventListener("click", () =>
    void conectarLectorPuertoSerie()
  );
  $("nfc-btn-serial-desconectar")?.addEventListener("click", () =>
    void desconectarLectorPuertoSerie()
  );
  $("nfc-btn-serial-solicitar-uid")?.addEventListener("click", () =>
    void solicitarUidPuertoSerie()
  );
  $("nfc-btn-guardar-inventario")?.addEventListener("click", () => {
    void guardarTarjetaInventario().catch((e) =>
      mensajeEstado(e?.message || "No se pudo guardar la tarjeta.", true)
    );
  });
  $("nfc-btn-editar")?.addEventListener("click", () => abrirEdicionTarjeta());
  $("nfc-btn-formatear")?.addEventListener("click", () => void formatearTarjetaOperario());
  $("nfc-form-operario")?.addEventListener("submit", (evento) => void guardarTarjetaOperario(evento));
  $("nfc-btn-cancelar-edicion")?.addEventListener("click", () => {
    const form = $("nfc-form-operario");
    if (form) form.hidden = true;
  });

  $("nfc-btn-webusb-conectar")?.addEventListener("click", () =>
    void conectarLectorWebUsb()
  );
  $("nfc-btn-webusb-leer")?.addEventListener("click", () =>
    void leerUidLectorWebUsb()
  );
  $("nfc-btn-webusb-desconectar")?.addEventListener("click", () =>
    void desconectarLectorWebUsbClick()
  );

  $("nfc-btn-captura-teclado")?.addEventListener("click", () =>
    prepararCapturaLectorTecladoUsb()
  );
  $("nfc-btn-detener-captura-teclado")?.addEventListener("click", () => {
    desactivarCapturaGlobalTeclado();
    mensajeEstado("Captura por teclado desactivada.", "info");
  });

  $("nfc-btn-webnfc-iniciar")?.addEventListener("click", () =>
    void iniciarLecturaWebNfc()
  );
  $("nfc-btn-webnfc-detener")?.addEventListener("click", () => detenerWebNfc());

  document.addEventListener("keydown", onDocumentKeydownCapturaNfc, true);
  nfcCapturaGlobalActiva = true;

  $("nfc-serial-leido")?.addEventListener("input", () =>
    programarIntentoUidDesdeInput()
  );
  $("nfc-serial-leido")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      aplicarUidDesdeLector($("nfc-serial-leido")?.value ?? "", "hid");
    }
  });
  $("nfc-serial-leido")?.addEventListener("blur", () => {
    if (!nfcCapturaGlobalActiva) {
      $("nfc-serial-leido")?.classList.remove("nfc-input-lector-focus");
    }
  });

  const avisoCtx = $("nfc-aviso-contexto");
  if (avisoCtx) {
    if (!contextoSeguroParaSerial()) {
      avisoCtx.style.display = "block";
      avisoCtx.textContent =
        "Estás sin contexto seguro (suele pasar con file:// o al abrir por IP tipo 192.168.x.x). " +
        textoAyudaContextoSeguro();
    } else {
      avisoCtx.style.display = "none";
    }
  }

  actualizarUiPuertoSerie(false);
  actualizarUiWebUsb(false);
  actualizarUiWebNfc(false);
  void refrescarPuertosAutorizadosUi();

  if (!hayWebSerial() && !hayWebUsb()) {
    mensajeEstado(
      hayWebNfc()
        ? "En este dispositivo puedes usar «Leer con el móvil» (Web NFC). En PC hace falta Chrome/Edge con puerto COM o USB."
        : "Usa Chrome o Edge para lector USB o puerto COM.",
      hayWebNfc() ? "info" : true
    );
  } else if (!contextoSeguroParaSerial()) {
    mensajeEstado(
      "Abre la app con contexto seguro (necesario para USB y COM). " +
        textoAyudaContextoSeguro(),
      true
    );
  } else {
    mensajeEstado("Lector desconectado.", "info");
  }
  iniciarPuenteLector();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
