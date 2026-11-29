/** Constantes y mensajes compartidos entre auth-portal y usuarios.js */

export const SUFIJO_EMAIL_ID_OPERARIO = "@repdimar-operators.local";

/** Ajuste de Ajuste globales: roles que pueden iniciar sesión. */
export const COLECCION_CONFIGURACION = "configuracion";
export const DOC_ACCESO_SITIO = "acceso";

/** Compara ids y etiquetas de rol sin acentos, espacios ni guiones. */
export function claveRol(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

export function esRolAdministrador(rol) {
  const n = claveRol(rol);
  return n === "administrador" || n === "admin";
}

const CLAVES_ROL_LECTURA = ["rol", "Rol", "role", "Role", "tipoRol", "tipoPerfil", "perfil", "tipoUsuario", "nivel"];

/** Nombre de campo normalizado: `tipoRol`, `Rol` y `tipo_perfil` coinciden. */
export function claveCampoRol(clave) {
  return claveRol(clave).replace(/_/g, "");
}

/** Alias de texto que la sesión y las tarjetas interpretan como rol. */
export function esClaveAliasRol(clave) {
  const k = claveCampoRol(clave);
  return (
    k === "rol" ||
    k === "role" ||
    k === "tiporol" ||
    k === "tipoperfil" ||
    k === "perfil" ||
    k === "tipousuario" ||
    k === "nivel"
  );
}

/** No pisa objetos ni textos largos (una biografía en `perfil` no es un rol). */
export function aliasRolSePuedeEscribir(clave, valor) {
  const k = claveCampoRol(clave);
  if (!esClaveAliasRol(clave)) return false;
  if (valor != null && typeof valor === "object") return false;
  if (k === "rol" || k === "role" || k === "tiporol") return true;
  if (typeof valor === "number") return false;
  if (valor == null) return true;
  const t = String(valor).trim();
  if (!t) return true;
  return t.length <= 48 && !/[\r\n@]/.test(t);
}

/** Primer rol con texto. Un `rol` vacío o un objeto no tapa `Rol` u otro alias. */
export function leerRolDocumento(data) {
  if (!data || typeof data !== "object") return "";
  const vistos = new Set();
  const leer = (clave, valor) => {
    if (vistos.has(clave)) return "";
    vistos.add(clave);
    if (!aliasRolSePuedeEscribir(clave, valor)) return "";
    return String(valor ?? "").trim();
  };
  for (const clave of CLAVES_ROL_LECTURA) {
    if (!Object.prototype.hasOwnProperty.call(data, clave)) continue;
    const t = leer(clave, data[clave]);
    if (t) return t;
  }
  for (const [clave, valor] of Object.entries(data)) {
    const t = leer(clave, valor);
    if (t) return t;
  }
  return "";
}

/** Mismo rol en `rol` y en cada alias de texto que el documento ya usa. */
export function parcheRolDocumento(data, rol) {
  const valor = String(rol ?? "").trim();
  const origen = data && typeof data === "object" ? data : {};
  const parche = { rol: valor };
  for (const [clave, actual] of Object.entries(origen)) {
    if (!aliasRolSePuedeEscribir(clave, actual)) continue;
    parche[clave] = valor;
  }
  return parche;
}

/** Avisa a la sesión abierta en esta pestaña, sin esperar otro snapshot. */
export function anunciarRolOperador(id, rol) {
  try {
    window.dispatchEvent(
      new CustomEvent("repdimar-operador-rol", {
        detail: { id: String(id || ""), rol: String(rol ?? "").trim() },
      })
    );
  } catch {
    /* sin window */
  }
}

/**
 * `rolesPermitidos` null: todavía no hay ajuste guardado y solo entra el administrador.
 * El administrador entra aunque no esté en la lista.
 */
export function rolPuedeIniciarSesion(rol, rolesPermitidos) {
  if (esRolAdministrador(rol)) return true;
  if (!Array.isArray(rolesPermitidos)) return false;
  const n = claveRol(rol);
  if (!n) return false;
  return rolesPermitidos.some((id) => claveRol(id) === n);
}

/** Evita el destello del overlay de login en la siguiente carga si esta pestaña cerró sesión bien. */
export const LS_AUTH_PORTAL_OK = "repdimar-portal-auth-ok";

export function authPortalMarcarSesionPersistida(ok) {
  try {
    if (ok) localStorage.setItem(LS_AUTH_PORTAL_OK, "1");
    else localStorage.removeItem(LS_AUTH_PORTAL_OK);
  } catch {
    /* modo privado / storage bloqueado */
  }
}

export function authPortalTeniaSesionPersistida() {
  try {
    return localStorage.getItem(LS_AUTH_PORTAL_OK) === "1";
  } catch {
    return false;
  }
}

const SS_ACCESO_VERIFICADO = "repdimar-acceso-verificado";

/** La ficha ya se comprobó en esta pestaña: no volver a pedirla al cambiar de ventana. */
export function guardarAccesoVerificado(uid) {
  try {
    sessionStorage.setItem(SS_ACCESO_VERIFICADO, String(uid || ""));
  } catch {
    /* modo privado */
  }
}

export function accesoYaVerificado(uid) {
  try {
    const guardado = sessionStorage.getItem(SS_ACCESO_VERIFICADO) || "";
    return Boolean(uid && guardado === uid);
  } catch {
    return false;
  }
}

export function olvidarAccesoVerificado() {
  try {
    sessionStorage.removeItem(SS_ACCESO_VERIFICADO);
  } catch {
    /* modo privado */
  }
}

/**
 * Email/Password en Firebase exige formato correo. Sin «@» se trata como ID de documento en operators.
 * @returns {{ emailFirebase: string; soloIdOperario: string | null }}
 */
/** Parte local del correo sintético de un ID, en minúsculas. Firebase guarda el correo así. */
export function idOperarioDesdeEmail(email) {
  const e = String(email ?? "").trim().toLowerCase();
  const suf = SUFIJO_EMAIL_ID_OPERARIO.toLowerCase();
  if (!e.endsWith(suf)) return "";
  return e.slice(0, -suf.length);
}

export function resolverEmailParaAuth(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { emailFirebase: "", soloIdOperario: null };
  if (s.includes("@")) return { emailFirebase: s, soloIdOperario: null };
  return {
    emailFirebase: s + SUFIJO_EMAIL_ID_OPERARIO,
    soloIdOperario: s,
  };
}

/** Mensajes legibles para errores de Firebase Authentication. */
export function mensajeErrorFirebaseAuth(e) {
  const code = String(e?.code ?? "");
  if (code === "auth/email-already-in-use") {
    return "Ese correo ya tiene cuenta en Authentication. Pulsa «Entrar» con la misma contraseña.";
  }
  if (code === "auth/weak-password") {
    return "Contraseña demasiado débil (Firebase pide al menos 6 caracteres).";
  }
  if (code === "auth/unauthorized-domain") {
    return (
      "Este origen no está autorizado para Firebase Auth. Consola → Authentication → Settings → " +
      "Authorized domains: añade exactamente el host que ves en la barra de direcciones (p. ej. localhost). " +
      "Si abres el HTML con doble clic (file://), usa un servidor local y http://localhost."
    );
  }
  if (code === "auth/network-request-failed") {
    return "Fallo de red al contactar Firebase (firewall, VPN o extensión bloqueando). Prueba otra red o desactiva bloqueadores.";
  }
  if (code === "auth/too-many-requests") {
    return "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";
  }
  if (code === "auth/operation-not-allowed") {
    return "Email/contraseña no está activado. Consola → Authentication → Sign-in method → Correo electrónico/contraseña → Activar.";
  }
  if (code === "auth/user-disabled") {
    return "Esta cuenta está deshabilitada en Firebase Authentication.";
  }
  if (code === "auth/user-not-found") {
    return "No existe ese usuario en este proyecto. Créalo en Authentication → Users (o revisa que sea el proyecto repdimarcol).";
  }
  if (code === "auth/wrong-password") {
    return "Contraseña incorrecta para ese correo.";
  }
  if (code === "auth/invalid-email") {
    return "El formato del correo no es válido.";
  }
  if (code === "auth/popup-blocked" || code === "auth/popup-closed-by-user") {
    return "Ventana de Google bloqueada o cerrada. Permite ventanas emergentes para este sitio e inténtalo de nuevo.";
  }
  if (code === "auth/cancelled-popup-request") {
    return "Inicio de sesión cancelado.";
  }
  if (code === "auth/invalid-credential") {
    return (
      "Firebase rechazó el acceso (invalid-credential). Tras intentar entrar, la app consultará si este correo existe en el proyecto."
    );
  }
  const tail = code ? ` (${code})` : "";
  return (e?.message || String(e)) + tail;
}

/** Texto para chip / menú de sesión (correo, ID operario sintético o UID corto). */
export function textoEtiquetaSesion(u) {
  if (!u) return "";
  const em = u.email ? String(u.email) : "";
  if (em.endsWith(SUFIJO_EMAIL_ID_OPERARIO)) {
    return `${em.slice(0, -SUFIJO_EMAIL_ID_OPERARIO.length)} · ID operario`;
  }
  return em || `UID ${u.uid.slice(0, 12)}…`;
}
