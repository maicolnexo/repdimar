/** PBKDF2-SHA-256 para almacenamiento (nunca guardar la clave en claro). */

export const PASSWORD_KDF_LABEL = "PBKDF2-SHA256-120000";

const ITERACIONES = 120000;
const LARGO_SAL = 16;
const LARGO_HASH = 32;

function bytesAHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexABytes(hex) {
  const limpio = String(hex || "").replace(/\s+/g, "");
  if (!limpio || limpio.length % 2) throw new Error("Salt/hash inválido.");
  const out = new Uint8Array(limpio.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(limpio.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function hashPasswordForStorage(plain) {
  const texto = String(plain ?? "");
  if (!texto) throw new Error("La contraseña no puede estar vacía.");
  const sal = crypto.getRandomValues(new Uint8Array(LARGO_SAL));
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(texto),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: sal, iterations: ITERACIONES, hash: "SHA-256" },
    base,
    LARGO_HASH * 8
  );
  return { saltHex: bytesAHex(sal), hashHex: bytesAHex(new Uint8Array(bits)) };
}

export async function verificarPassword(plain, saltHex, hashHex) {
  const texto = String(plain ?? "");
  const sal = hexABytes(saltHex);
  const esperado = hexABytes(hashHex);
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(texto),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: sal, iterations: ITERACIONES, hash: "SHA-256" },
    base,
    esperado.length * 8
  );
  const obtenido = new Uint8Array(bits);
  if (obtenido.length !== esperado.length) return false;
  let diff = 0;
  for (let i = 0; i < obtenido.length; i++) diff |= obtenido[i] ^ esperado[i];
  return diff === 0;
}
