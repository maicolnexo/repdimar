/**
 * Mismo formato que PasswordUtils de la app Android: prefijo rp1. + AES-GCM.
 * La contraseña y el documento se guardan así. El ID de operador no entra aquí.
 */

const PREFIJO = "rp1.";
const SEMILLA = "repdimar-campo-v1";
const CLAVE_LEGADO = "REPDIMAR2025";

const CAMPOS = new Set([
  "contraseña",
  "contrasena",
  "password",
  "documento",
  "cedula",
  "cédula",
]);

let claveCache = null;

function normalizarClave(clave) {
  return String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function esCampoCifrado(clave) {
  return CAMPOS.has(normalizarClave(clave));
}

function bytesABase64(bytes) {
  let texto = "";
  for (const b of bytes) texto += String.fromCharCode(b);
  return btoa(texto);
}

function base64ABytes(texto) {
  const bin = atob(String(texto).replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function claveAes() {
  if (claveCache) return claveCache;
  const resumen = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SEMILLA));
  claveCache = await crypto.subtle.importKey("raw", resumen, "AES-GCM", false, ["encrypt", "decrypt"]);
  return claveCache;
}

function cifrarLegado(plano) {
  let chars = "";
  for (let i = 0; i < plano.length; i++) {
    const suma = (plano.charCodeAt(i) + CLAVE_LEGADO.charCodeAt(i % CLAVE_LEGADO.length)) % 256;
    chars += String.fromCharCode(suma);
  }
  return bytesABase64(new TextEncoder().encode(chars));
}

function descifrarLegado(cifrado) {
  try {
    const chars = new TextDecoder().decode(base64ABytes(cifrado));
    let plano = "";
    for (let i = 0; i < chars.length; i++) {
      const code = (chars.charCodeAt(i) - CLAVE_LEGADO.charCodeAt(i % CLAVE_LEGADO.length) + 256) % 256;
      plano += String.fromCharCode(code);
    }
    return plano;
  } catch {
    return null;
  }
}

function planoSiLegado(texto) {
  const plano = descifrarLegado(texto);
  if (plano == null) return null;
  const otra = cifrarLegado(plano).replace(/\s+/g, "");
  const guardada = String(texto).replace(/\s+/g, "");
  return otra === guardada ? plano : null;
}

export async function cifrarTexto(valor) {
  const limpio = String(valor ?? "").trim();
  if (!limpio || limpio.startsWith(PREFIJO)) return limpio;
  const plano = planoSiLegado(limpio) ?? limpio;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cuerpo = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await claveAes(),
      new TextEncoder().encode(plano)
    )
  );
  const junto = new Uint8Array(iv.length + cuerpo.length);
  junto.set(iv, 0);
  junto.set(cuerpo, iv.length);
  return PREFIJO + bytesABase64(junto);
}

export async function descifrarTexto(valor) {
  const limpio = String(valor ?? "").trim();
  if (!limpio) return "";
  if (limpio.startsWith(PREFIJO)) {
    try {
      const junto = base64ABytes(limpio.slice(PREFIJO.length));
      if (junto.length < 12 + 16) return limpio;
      const iv = junto.slice(0, 12);
      const cuerpo = junto.slice(12);
      const plano = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await claveAes(), cuerpo);
      return new TextDecoder().decode(plano);
    } catch {
      return limpio;
    }
  }
  return planoSiLegado(limpio) ?? limpio;
}

export async function abrirCampos(data) {
  if (!data || typeof data !== "object") return data;
  const out = { ...data };
  for (const clave of Object.keys(out)) {
    if (!esCampoCifrado(clave) || typeof out[clave] !== "string") continue;
    out[clave] = await descifrarTexto(out[clave]);
  }
  return out;
}

export async function cerrarCampos(data) {
  if (!data || typeof data !== "object") return data;
  const out = { ...data };
  for (const clave of Object.keys(out)) {
    if (!esCampoCifrado(clave) || typeof out[clave] !== "string" || !out[clave]) continue;
    out[clave] = await cifrarTexto(out[clave]);
  }
  return out;
}
