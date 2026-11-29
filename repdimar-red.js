/**
 * Planeta de conexión (esquina inferior derecha) y consumo de la sesión:
 * carga (subida), descarga y latencia.
 * En Offline la app no mueve datos: no se cuenta ni se mide latencia.
 * El parche de red se instala al importar, antes de Firebase.
 */
import { estaRepdimarOnline, REPDIMAR_ONLINE_EVENT } from "./repdimar-online.js?v=actualiza1";

const LS_CONSUMO = "repdimar-red-consumo-online";
const LS_CONSUMO_ANTERIOR = "repdimar-red-consumo";
const MARCA_SONDA = "repdimar-lat=";
const SONDA_MS = 8000;

const estado = {
  carga: 0,
  descarga: 0,
  latenciaMs: null,
  sinRed: false,
};

/** @type {HTMLButtonElement | null} */
let botonEl = null;
/** @type {HTMLElement | null} */
let barraEl = null;
/** @type {ReturnType<typeof setInterval> | null} */
let sondaTimer = null;
let guardarTimer = 0;
let pintarPendiente = false;
let sondaEnCurso = false;

function cargarConsumoGuardado() {
  try {
    sessionStorage.removeItem(LS_CONSUMO_ANTERIOR);
  } catch {
    /* sin sessionStorage */
  }
  try {
    const o = JSON.parse(sessionStorage.getItem(LS_CONSUMO) || "");
    if (!o || typeof o !== "object") return;
    if (Number.isFinite(o.carga) && o.carga >= 0) estado.carga = o.carga;
    if (Number.isFinite(o.descarga) && o.descarga >= 0) estado.descarga = o.descarga;
    if (Number.isFinite(o.latenciaMs) && o.latenciaMs >= 0) estado.latenciaMs = o.latenciaMs;
  } catch {
    /* sin sessionStorage */
  }
}

function programarGuardado() {
  if (guardarTimer) return;
  guardarTimer = window.setTimeout(() => {
    guardarTimer = 0;
    try {
      sessionStorage.setItem(
        LS_CONSUMO,
        JSON.stringify({
          carga: estado.carga,
          descarga: estado.descarga,
          latenciaMs: estado.latenciaMs,
        })
      );
    } catch {
      /* sin sessionStorage */
    }
  }, 400);
}

function pedirPintar() {
  if (pintarPendiente) return;
  pintarPendiente = true;
  requestAnimationFrame(() => {
    pintarPendiente = false;
    pintarPlaneta();
  });
}

function sumarCarga(n) {
  if (!estaRepdimarOnline()) return;
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return;
  estado.carga += v;
  programarGuardado();
  pedirPintar();
}

function sumarDescarga(n) {
  if (!estaRepdimarOnline()) return;
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return;
  estado.descarga += v;
  programarGuardado();
  pedirPintar();
}

function anotarLatencia(ms) {
  if (!estaRepdimarOnline()) return;
  const v = Number(ms);
  if (!Number.isFinite(v) || v < 0) return;
  estado.latenciaMs = Math.round(v);
  estado.sinRed = false;
  programarGuardado();
  pedirPintar();
}

function bytesDeBody(body) {
  if (body == null) return 0;
  if (typeof body === "string") return new Blob([body]).size;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
    return new Blob([body.toString()]).size;
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    let n = 0;
    for (const [, valor] of body.entries()) {
      if (typeof valor === "string") n += new Blob([valor]).size;
      else if (valor && typeof valor.size === "number") n += valor.size;
    }
    return n;
  }
  return 0;
}

function urlDe(input) {
  try {
    if (typeof input === "string") return input;
    if (typeof URL !== "undefined" && input instanceof URL) return input.href;
    if (typeof Request !== "undefined" && input instanceof Request) return input.url || "";
  } catch {
    /* noop */
  }
  return "";
}

function esSonda(url) {
  return String(url || "").includes(MARCA_SONDA);
}

function bytesSubida(input, init) {
  if (init && Object.prototype.hasOwnProperty.call(init, "body") && init.body != null) {
    return bytesDeBody(init.body);
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    const h = input.headers?.get?.("content-length");
    const n = Number(h);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function instalarParcheRed() {
  if (window.__repdimarRedInstalada) return;
  window.__repdimarRedInstalada = true;
  cargarConsumoGuardado();

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async function repdimarFetch(input, init) {
    const url = urlDe(input);
    const sonda = esSonda(url);
    if (!estaRepdimarOnline()) return fetchOriginal(input, init);
    const subida = sonda ? 0 : bytesSubida(input, init);
    const t0 = performance.now();
    const respuesta = await fetchOriginal(input, init);
    if (sonda) {
      anotarLatencia(performance.now() - t0);
      return respuesta;
    }
    sumarCarga(subida);
    const len = Number(respuesta.headers?.get?.("content-length"));
    if (Number.isFinite(len) && len > 0) {
      sumarDescarga(len);
    } else {
      respuesta
        .clone()
        .blob()
        .then((b) => sumarDescarga(b.size))
        .catch(() => {});
    }
    return respuesta;
  };

  const openOriginal = XMLHttpRequest.prototype.open;
  const sendOriginal = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function repdimarXhrOpen(method, url, ...resto) {
    this.__repdimarUrl = String(url || "");
    return openOriginal.call(this, method, url, ...resto);
  };
  XMLHttpRequest.prototype.send = function repdimarXhrSend(body) {
    const sonda = esSonda(this.__repdimarUrl);
    if (!estaRepdimarOnline()) return sendOriginal.call(this, body);
    const subida = sonda ? 0 : bytesDeBody(body);
    const t0 = performance.now();
    this.addEventListener("loadend", () => {
      if (sonda) {
        anotarLatencia(performance.now() - t0);
        return;
      }
      sumarCarga(subida);
      try {
        const h = this.getResponseHeader("content-length");
        const n = Number(h);
        if (Number.isFinite(n) && n > 0) {
          sumarDescarga(n);
          return;
        }
      } catch {
        /* cabecera no expuesta */
      }
      try {
        if (this.response instanceof ArrayBuffer) {
          sumarDescarga(this.response.byteLength);
          return;
        }
        if (typeof Blob !== "undefined" && this.response instanceof Blob) {
          sumarDescarga(this.response.size);
          return;
        }
        if (typeof this.response === "string" && this.response) {
          sumarDescarga(new Blob([this.response]).size);
          return;
        }
      } catch {
        /* responseType no legible */
      }
      try {
        if (typeof this.responseText === "string" && this.responseText) {
          sumarDescarga(new Blob([this.responseText]).size);
        }
      } catch {
        /* responseType distinto de texto */
      }
    });
    return sendOriginal.call(this, body);
  };

  try {
    const vistos = new Set();
    const tomar = (entrada) => {
      if (!entrada) return;
      const id = `${entrada.name}|${entrada.startTime}`;
      if (vistos.has(id)) return;
      vistos.add(id);
      if (esSonda(entrada.name)) return;
      const tipo = entrada.initiatorType;
      if (tipo === "fetch" || tipo === "xmlhttprequest") return;
      const bytes = Number(entrada.transferSize) || 0;
      if (bytes > 0) sumarDescarga(bytes);
    };
    if (typeof PerformanceObserver === "function") {
      const obs = new PerformanceObserver((lista) => {
        for (const entrada of lista.getEntries()) tomar(entrada);
      });
      obs.observe({ type: "resource", buffered: true });
    }
    const nav = performance.getEntriesByType("navigation")[0];
    if (nav && Number(nav.transferSize) > 0) sumarDescarga(nav.transferSize);
  } catch {
    /* performance no disponible */
  }
}

function formatoBytes(n) {
  const v = Math.max(0, Number(n) || 0);
  const fmt = (num, unidad) =>
    `${new Intl.NumberFormat("es-CO", {
      maximumFractionDigits: num >= 100 ? 0 : 1,
    }).format(num)} ${unidad}`;
  if (v < 1024) return fmt(v, "B");
  if (v < 1024 * 1024) return fmt(v / 1024, "KB");
  if (v < 1024 * 1024 * 1024) return fmt(v / (1024 * 1024), "MB");
  return fmt(v / (1024 * 1024 * 1024), "GB");
}

function formatoLatencia(ms) {
  if (!Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
}

function anchoBarra(valor, tope) {
  if (!Number.isFinite(valor) || valor <= 0 || !Number.isFinite(tope) || tope <= 0) return 0;
  return Math.max(8, Math.min(100, (valor / tope) * 100));
}

function pintarPlaneta() {
  if (!botonEl) return;
  const enLinea = estaRepdimarOnline();
  botonEl.classList.toggle("is-online", enLinea);
  botonEl.classList.toggle("is-offline", !enLinea);
  const estadoTxt = enLinea ? "En línea" : "Fuera de línea";
  botonEl.title = enLinea
    ? "En línea. Pulsa para ver carga, descarga y latencia."
    : "Fuera de línea. Sin carga ni descarga de datos.";
  botonEl.setAttribute("aria-label", botonEl.title);
  if (!barraEl) return;
  const carga = enLinea ? estado.carga : 0;
  const descarga = enLinea ? estado.descarga : 0;
  const latencia = enLinea ? estado.latenciaMs : null;
  const topeDatos = Math.max(carga, descarga, 1);
  const cargaFill = barraEl.querySelector("[data-planeta-fill='carga']");
  const descargaFill = barraEl.querySelector("[data-planeta-fill='descarga']");
  const latFill = barraEl.querySelector("[data-planeta-fill='latencia']");
  const cargaVal = barraEl.querySelector("[data-planeta-val='carga']");
  const descargaVal = barraEl.querySelector("[data-planeta-val='descarga']");
  const latVal = barraEl.querySelector("[data-planeta-val='latencia']");
  if (cargaFill) cargaFill.style.width = `${anchoBarra(carga, topeDatos)}%`;
  if (descargaFill) descargaFill.style.width = `${anchoBarra(descarga, topeDatos)}%`;
  if (latFill) {
    latFill.style.width = !enLinea || estado.sinRed ? "0%" : `${anchoBarra(latencia, 500)}%`;
  }
  if (cargaVal) cargaVal.textContent = formatoBytes(carga);
  if (descargaVal) descargaVal.textContent = formatoBytes(descarga);
  if (latVal) {
    latVal.textContent = !enLinea ? "—" : estado.sinRed ? "Sin red" : formatoLatencia(latencia);
  }
}

function fijarBarraAbierta(abierta) {
  if (!barraEl || !botonEl) return;
  barraEl.hidden = !abierta;
  botonEl.setAttribute("aria-expanded", abierta ? "true" : "false");
  if (abierta && estaRepdimarOnline()) void sondarLatencia();
}

async function sondarLatencia() {
  if (!estaRepdimarOnline()) {
    pedirPintar();
    return;
  }
  if (sondaEnCurso) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    estado.sinRed = true;
    pedirPintar();
    return;
  }
  sondaEnCurso = true;
  const url = new URL("repdimar-latencia.txt", window.location.href);
  url.searchParams.set("repdimar-lat", String(Date.now()));
  try {
    await fetch(url.href, { method: "GET", cache: "no-store", credentials: "same-origin" });
  } catch {
    estado.sinRed = true;
    estado.latenciaMs = null;
    pedirPintar();
  } finally {
    sondaEnCurso = false;
  }
}

function iniciarSonda() {
  if (sondaTimer) return;
  void sondarLatencia();
  sondaTimer = setInterval(() => {
    void sondarLatencia();
  }, SONDA_MS);
  window.addEventListener("online", () => {
    if (estaRepdimarOnline()) void sondarLatencia();
  });
  window.addEventListener("offline", () => {
    if (!estaRepdimarOnline()) {
      pedirPintar();
      return;
    }
    estado.sinRed = true;
    pedirPintar();
  });
  window.addEventListener(REPDIMAR_ONLINE_EVENT, () => {
    if (estaRepdimarOnline()) void sondarLatencia();
    else pedirPintar();
  });
}

export function mountRepdimarPlaneta() {
  if (document.getElementById("repdimar-planeta-root")) {
    pintarPlaneta();
    return;
  }
  const root = document.createElement("div");
  root.id = "repdimar-planeta-root";
  root.className = "repdimar-planeta-root";

  const barra = document.createElement("div");
  barra.id = "repdimar-planeta-barra";
  barra.className = "repdimar-planeta-barra";
  barra.hidden = true;
  barra.setAttribute("role", "region");
  barra.setAttribute("aria-label", "Consumo de datos de esta sesión");
  barra.innerHTML = `
    <div class="repdimar-planeta-metrica">
      <span class="repdimar-planeta-eti">Carga</span>
      <span class="repdimar-planeta-metro" aria-hidden="true"><span class="repdimar-planeta-fill is-carga" data-planeta-fill="carga"></span></span>
      <strong data-planeta-val="carga">0 B</strong>
    </div>
    <div class="repdimar-planeta-metrica">
      <span class="repdimar-planeta-eti">Descarga</span>
      <span class="repdimar-planeta-metro" aria-hidden="true"><span class="repdimar-planeta-fill is-descarga" data-planeta-fill="descarga"></span></span>
      <strong data-planeta-val="descarga">0 B</strong>
    </div>
    <div class="repdimar-planeta-metrica">
      <span class="repdimar-planeta-eti">Latencia</span>
      <span class="repdimar-planeta-metro" aria-hidden="true"><span class="repdimar-planeta-fill is-latencia" data-planeta-fill="latencia"></span></span>
      <strong data-planeta-val="latencia">—</strong>
    </div>`;

  const boton = document.createElement("button");
  boton.type = "button";
  boton.id = "repdimar-planeta-btn";
  boton.className = "repdimar-planeta-btn is-offline";
  boton.setAttribute("aria-expanded", "false");
  boton.innerHTML = `<svg class="repdimar-planeta-ico" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" stroke-width="2.4"/>
    <ellipse cx="32" cy="32" rx="9" ry="22" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <path d="M11 32h42M14 22h36M14 42h36" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    <circle cx="24" cy="26" r="4.2" fill="currentColor" opacity="0.85"/>
    <ellipse cx="40" cy="38" rx="7" ry="4.2" fill="currentColor" opacity="0.8"/>
  </svg>`;

  boton.addEventListener("click", (e) => {
    e.stopPropagation();
    fijarBarraAbierta(barra.hidden);
  });

  document.addEventListener("click", (e) => {
    if (barra.hidden) return;
    if (root.contains(e.target)) return;
    fijarBarraAbierta(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !barra.hidden) fijarBarraAbierta(false);
  });

  root.appendChild(barra);
  root.appendChild(boton);
  document.body.appendChild(root);
  botonEl = boton;
  barraEl = barra;
  pintarPlaneta();
  iniciarSonda();
  window.addEventListener(REPDIMAR_ONLINE_EVENT, () => pintarPlaneta());
}

instalarParcheRed();
