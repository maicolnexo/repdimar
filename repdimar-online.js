/**
 * Modo Online / Offline global del panel REPDIMAR.
 * Offline: congela lecturas, escrituras y callbacks de tiempo real.
 * Online: pide minutos de permanencia; a 60 s del final avisa para extender.
 * Si no responde → Offline; 5 min después cierra la sesión de acceso.
 */

const LS_KEY = "repdimar-online-session";
const LS_CIERRE = "repdimar-offline-logout-at";
const EVT = "repdimar-online-change";
const EVT_CIERRE_SESION = "repdimar-cerrar-sesion-por-offline";
const AVISO_MS = 60 * 1000;
const CIERRE_SESION_MS = 5 * 60 * 1000;

/** @type {ReturnType<typeof setTimeout> | null} */
let timerAviso = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let timerFin = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let timerCierreSesion = null;
/** @type {ReturnType<typeof setInterval> | null} */
let intervalDialogo = null;
/** @type {HTMLDivElement | null} */
let dialogoEl = null;
let avisoYaMostradoParaUntil = null;

/**
 * @returns {{ online: boolean, until: number|null, minutos: number|null }}
 */
function leerEstado() {
  try {
    const raw = sessionStorage.getItem(LS_KEY);
    if (!raw) return { online: false, until: null, minutos: null };
    const o = JSON.parse(raw);
    const until = Number(o?.until) || null;
    const online = Boolean(o?.online) && until != null && Date.now() < until;
    if (o?.online && !online) {
      sessionStorage.removeItem(LS_KEY);
      return { online: false, until: null, minutos: null };
    }
    return {
      online,
      until: online ? until : null,
      minutos: online ? Number(o?.minutos) || null : null,
    };
  } catch {
    return { online: false, until: null, minutos: null };
  }
}

/**
 * @param {{ online: boolean, until: number|null, minutos: number|null }} st
 */
function guardarEstado(st) {
  try {
    if (!st.online) {
      sessionStorage.removeItem(LS_KEY);
      return;
    }
    sessionStorage.setItem(
      LS_KEY,
      JSON.stringify({
        online: true,
        until: st.until,
        minutos: st.minutos,
      })
    );
  } catch {
    /* sin sessionStorage */
  }
}

function emitirCambio(st) {
  const detail = {
    online: st.online,
    until: st.until,
    minutos: st.minutos,
    restantesMs: st.online && st.until ? Math.max(0, st.until - Date.now()) : 0,
  };
  try {
    window.dispatchEvent(new CustomEvent(EVT, { detail }));
  } catch {
    /* noop */
  }
  try {
    document.documentElement.classList.toggle("repdimar-offline", !st.online);
    document.documentElement.classList.toggle("repdimar-online", st.online);
  } catch {
    /* noop */
  }
}

function limpiarTimersOnline() {
  if (timerAviso) {
    clearTimeout(timerAviso);
    timerAviso = null;
  }
  if (timerFin) {
    clearTimeout(timerFin);
    timerFin = null;
  }
}

function limpiarTimerCierreSesion() {
  if (timerCierreSesion) {
    clearTimeout(timerCierreSesion);
    timerCierreSesion = null;
  }
}

function cancelarCierreSesionPendiente() {
  limpiarTimerCierreSesion();
  try {
    sessionStorage.removeItem(LS_CIERRE);
  } catch {
    /* noop */
  }
}

function programarCierreSesionEn5Min() {
  const at = Date.now() + CIERRE_SESION_MS;
  try {
    sessionStorage.setItem(LS_CIERRE, String(at));
  } catch {
    /* noop */
  }
  limpiarTimerCierreSesion();
  const ms = Math.max(0, at - Date.now());
  timerCierreSesion = setTimeout(() => {
    emitirCierreSesion();
  }, ms + 40);
  mostrarToastOnline(
    "Sin respuesta a la extensión Online. En 5 minutos se cerrará la sesión.",
    "off"
  );
}

function emitirCierreSesion() {
  cancelarCierreSesionPendiente();
  mostrarToastOnline("Cerrando sesión por inactividad Offline…", "off");
  try {
    window.dispatchEvent(new CustomEvent(EVT_CIERRE_SESION, { detail: { motivo: "offline-timeout" } }));
  } catch {
    /* noop */
  }
}

function restaurarCierreSesionSiPendiente() {
  try {
    const raw = sessionStorage.getItem(LS_CIERRE);
    if (!raw) return;
    const at = Number(raw);
    if (!Number.isFinite(at)) {
      sessionStorage.removeItem(LS_CIERRE);
      return;
    }
    const ms = at - Date.now();
    if (ms <= 0) {
      emitirCierreSesion();
      return;
    }
    limpiarTimerCierreSesion();
    timerCierreSesion = setTimeout(() => emitirCierreSesion(), ms + 40);
  } catch {
    /* noop */
  }
}

function cerrarDialogoExtension() {
  if (intervalDialogo) {
    clearInterval(intervalDialogo);
    intervalDialogo = null;
  }
  if (dialogoEl) {
    dialogoEl.remove();
    dialogoEl = null;
  }
}

function mostrarDialogoExtension(until) {
  if (dialogoEl) return;
  avisoYaMostradoParaUntil = until;

  const wrap = document.createElement("div");
  wrap.id = "repdimar-online-extend-dialog";
  wrap.className = "repdimar-online-extend-dialog";
  wrap.setAttribute("role", "alertdialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-labelledby", "repdimar-online-extend-title");
  wrap.innerHTML = `
    <div class="repdimar-online-extend-card">
      <h3 id="repdimar-online-extend-title">Tiempo Online por terminar</h3>
      <p>Quedan menos de <strong>60 segundos</strong> en Online. ¿Desea extender el tiempo?</p>
      <p class="repdimar-online-extend-count">Si no responde, pasará a Offline en <strong id="repdimar-online-extend-secs">60</strong> s.<br />
      Tras eso, la sesión se cerrará en 5 minutos.</p>
      <div class="repdimar-online-extend-actions">
        <button type="button" class="repdimar-online-extend-yes" id="repdimar-online-extend-yes">Extender tiempo</button>
        <button type="button" class="repdimar-online-extend-no" id="repdimar-online-extend-no">Pasar a Offline</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  dialogoEl = wrap;

  let respondido = false;
  const finDialogo = Math.min(until, Date.now() + AVISO_MS);

  const actualizarSecs = () => {
    const secs = Math.max(0, Math.ceil((finDialogo - Date.now()) / 1000));
    const el = document.getElementById("repdimar-online-extend-secs");
    if (el) el.textContent = String(secs);
    return secs;
  };
  actualizarSecs();

  const finalizarSinRespuesta = () => {
    if (respondido) return;
    respondido = true;
    cerrarDialogoExtension();
    ponerOffline({ silencioso: false, motivo: "tiempo", programarCierreSesion: true });
  };

  intervalDialogo = setInterval(() => {
    if (actualizarSecs() <= 0) finalizarSinRespuesta();
  }, 250);

  wrap.querySelector("#repdimar-online-extend-yes")?.addEventListener("click", () => {
    if (respondido) return;
    respondido = true;
    cerrarDialogoExtension();
    cancelarCierreSesionPendiente();
    const raw = window.prompt(
      "¿Cuántos minutos más desea permanecer Online?",
      String(leerEstado().minutos || 30)
    );
    if (raw == null) {
      ponerOffline({ motivo: "tiempo", programarCierreSesion: true });
      return;
    }
    const n = parseInt(String(raw).trim(), 10);
    if (!Number.isFinite(n) || n < 1) {
      window.alert("Minutos no válidos. Se pasará a Offline.");
      ponerOffline({ motivo: "tiempo", programarCierreSesion: true });
      return;
    }
    activarOnline(n);
  });

  wrap.querySelector("#repdimar-online-extend-no")?.addEventListener("click", () => {
    if (respondido) return;
    respondido = true;
    cerrarDialogoExtension();
    ponerOffline({ motivo: "tiempo", programarCierreSesion: true });
  });
}

function programarFin(until) {
  limpiarTimersOnline();
  if (!until) return;

  const ahora = Date.now();
  const msHastaFin = Math.max(0, until - ahora);
  const msHastaAviso = Math.max(0, until - AVISO_MS - ahora);

  // Si ya estamos dentro de la ventana de 60 s, mostrar aviso ya
  if (msHastaFin <= AVISO_MS) {
    if (avisoYaMostradoParaUntil !== until) {
      mostrarDialogoExtension(until);
    }
  } else {
    timerAviso = setTimeout(() => {
      if (!estaRepdimarOnline()) return;
      const st = leerEstado();
      if (!st.until || st.until !== until) return;
      mostrarDialogoExtension(until);
    }, msHastaAviso);
  }

  timerFin = setTimeout(() => {
    if (dialogoEl) return; // el diálogo se encarga al llegar a 0
    ponerOffline({ silencioso: false, motivo: "tiempo", programarCierreSesion: true });
  }, msHastaFin + 50);
}

export function estaRepdimarOnline() {
  return leerEstado().online;
}

export function obtenerEstadoOnline() {
  const st = leerEstado();
  return {
    ...st,
    restantesMs: st.online && st.until ? Math.max(0, st.until - Date.now()) : 0,
  };
}

/**
 * Bloquea movimiento de datos si está Offline.
 * @param {string} [accion]
 */
export function assertPuedeMoverDatos(accion = "datos") {
  if (estaRepdimarOnline()) return;
  const err = new Error(
    `Modo Offline activo: se congeló «${accion}». Active Online en el menú para sincronizar.`
  );
  err.name = "RepdimarOfflineError";
  throw err;
}

export function ponerOffline(opciones = {}) {
  const {
    silencioso = false,
    motivo = "manual",
    programarCierreSesion = false,
  } = opciones;
  limpiarTimersOnline();
  cerrarDialogoExtension();
  avisoYaMostradoParaUntil = null;
  const st = { online: false, until: null, minutos: null };
  guardarEstado(st);
  emitirCambio(st);

  if (programarCierreSesion) {
    programarCierreSesionEn5Min();
  } else {
    cancelarCierreSesionPendiente();
  }

  if (!silencioso) {
    const msg =
      motivo === "tiempo"
        ? "Tiempo Online agotado. Datos congelados (Offline)."
        : "Modo Offline: llamadas y movimiento de datos congelados.";
    mostrarToastOnline(msg, "off");
  }
  return st;
}

/**
 * Activa Online por N minutos.
 * @param {number} minutos
 */
export function activarOnline(minutos, opciones = {}) {
  const m = Math.min(240, Math.max(1, Math.round(Number(minutos) || 0)));
  if (!Number.isFinite(m) || m < 1) {
    throw new Error("Indique minutos válidos (1–240).");
  }
  cancelarCierreSesionPendiente();
  cerrarDialogoExtension();
  avisoYaMostradoParaUntil = null;
  const until = Date.now() + m * 60 * 1000;
  const st = { online: true, until, minutos: m };
  guardarEstado(st);
  programarFin(until);
  emitirCambio(st);
  if (!opciones.silencioso) {
    mostrarToastOnline(
      `Online activo por ${m} min. A 60 s del final se pedirá extender el tiempo.`,
      "on"
    );
  }
  return st;
}

/**
 * Pregunta minutos y activa Online. Devuelve true si se activó.
 */
export function pedirYActivarOnline() {
  const raw = window.prompt(
    "¿Cuántos minutos desea permanecer Online?\nA 60 segundos del final se preguntará si desea extender.\nSi no responde, pasará a Offline y 5 minutos después se cerrará la sesión.",
    "30"
  );
  if (raw == null) return false;
  const n = parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n) || n < 1) {
    window.alert("Minutos no válidos. Escriba un número entre 1 y 240.");
    return false;
  }
  activarOnline(n);
  setTimeout(() => {
    try {
      window.location.reload();
    } catch {
      /* noop */
    }
  }, 280);
  return true;
}

/**
 * Alterna Online ↔ Offline desde el botón del menú.
 * @returns {boolean} estado online resultante
 */
export function alternarOnlineDesdeMenu() {
  if (estaRepdimarOnline()) {
    const ok = window.confirm(
      "¿Pasar a Offline?\nSe congelarán lecturas, escrituras y actualizaciones en vivo.\n(No se cerrará la sesión automáticamente.)"
    );
    if (!ok) return true;
    ponerOffline({ motivo: "manual", programarCierreSesion: false });
    return false;
  }
  pedirYActivarOnline();
  return estaRepdimarOnline();
}

function mostrarToastOnline(texto, tipo) {
  let el = document.getElementById("repdimar-online-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "repdimar-online-toast";
    el.className = "repdimar-online-toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = texto;
  el.classList.toggle("is-on", tipo === "on");
  el.classList.toggle("is-off", tipo === "off");
  el.classList.add("is-visible");
  clearTimeout(el.__hideTimer);
  el.__hideTimer = setTimeout(() => {
    el.classList.remove("is-visible");
  }, 4800);
}

/** Restaura timers si la pestaña ya tenía Online o cierre de sesión pendiente. */
export function iniciarControlOnline() {
  const st = leerEstado();
  emitirCambio(st);
  if (st.online && st.until) {
    cancelarCierreSesionPendiente();
    programarFin(st.until);
  } else {
    restaurarCierreSesionSiPendiente();
  }
  return st;
}

export const REPDIMAR_ONLINE_EVENT = EVT;
export const REPDIMAR_CIERRE_SESION_EVENT = EVT_CIERRE_SESION;
